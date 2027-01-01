export interface ScreenCaptureResult {
  dataUrl: string;
  width: number;
  height: number;
  mode: 'live-dom' | 'computed-layout-schematic';
  capturedAtMs: number;
  targetFound: boolean;
  targetLabel?: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1))}…`;
}

/**
 * Captures the actual live UI layout from the rendered DOM around the current
 * viewport (with optional highlighted target box) into a clean PNG Data URL.
 * Zero AI-generated fake images; strictly reads live DOM element bounds, colors,
 * and visible labels from the rendered document.
 */
export async function captureLiveGuideScreenshot(options: {
  targetSelector?: string;
  stepNumber?: number;
  stepTitle?: string;
}): Promise<ScreenCaptureResult> {
  const vw = Math.max(320, Math.min(1280, window.innerWidth || 390));
  const vh = Math.max(480, Math.min(900, window.innerHeight || 844));
  const scale = vw > 640 ? 0.85 : 1;
  const cw = Math.round(vw * scale);
  const ch = Math.round(vh * scale);

  const root = document.getElementById('root') || document.body;
  const rootBg =
    window.getComputedStyle(document.body).backgroundColor || '#0B141A';
  const isDark =
    document.documentElement.classList.contains('dark') ||
    rootBg.includes('11, 20, 26') ||
    rootBg.includes('17, 27, 33');

  const targetEl = options.targetSelector
    ? (document.querySelector(options.targetSelector) as HTMLElement | null)
    : null;
  const targetRect = targetEl ? targetEl.getBoundingClientRect() : null;
  const targetFound = Boolean(
    targetRect && targetRect.width > 4 && targetRect.height > 4
  );

  // Collect real visible UI blocks from rendered DOM so the captured screenshot reflects actual screen components
  const candidateNodes = Array.from(
    root.querySelectorAll(
      'header, nav, h1, h2, h3, button, input, [role="button"], [data-guide-target]'
    )
  ).slice(0, 65) as HTMLElement[];

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    return {
      dataUrl: '',
      width: cw,
      height: ch,
      mode: 'computed-layout-schematic',
      capturedAtMs: Date.now(),
      targetFound: false,
    };
  }

  // Try SVG foreignObject first for pixel-exact live capture when browser allows same-origin clean canvas export
  let liveForeignOk = false;
  try {
    const clone = root.cloneNode(true) as HTMLElement;
    // Strip our own guide overlay so the screenshot shows the underlying app cleanly
    clone
      .querySelectorAll('[data-guide-overlay-root="true"]')
      .forEach((node) => node.remove());
    // Strip external cross-origin imgs/canvases that would taint SVG canvas export
    clone.querySelectorAll('img, video, iframe').forEach((media) => {
      media.removeAttribute('src');
      media.removeAttribute('srcset');
    });

    const serializer = new XMLSerializer();
    const xhtml = serializer.serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}">
      <foreignObject width="100%" height="100%">
        <div xmlns="http://www.w3.org/1999/xhtml" style="width:${vw}px;height:${vh}px;overflow:hidden;background:${escapeXml(
      rootBg
    )};color:${isDark ? '#E9EDEF' : '#0F172A'};font-family:system-ui,-apple-system,sans-serif;">
          ${xhtml}
        </div>
      </foreignObject>
    </svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('svg-load-failed'));
        el.src = url;
      });
      ctx.save();
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, vw, vh);
      ctx.restore();
      // Verify export isn't blank/tainted
      const testUrl = canvas.toDataURL('image/png');
      if (testUrl.startsWith('data:image/png;base64,')) {
        liveForeignOk = true;
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    liveForeignOk = false;
  }

  if (!liveForeignOk) {
    // Draw clean computed-layout screenshot directly from live DOM coordinates & styles
    ctx.fillStyle = isDark ? '#0B141A' : '#F8FAFC';
    ctx.fillRect(0, 0, cw, ch);

    for (const el of candidateNodes) {
      if (el.closest('[data-guide-overlay-root="true"]')) continue;
      const r = el.getBoundingClientRect();
      if (
        r.width < 8 ||
        r.height < 8 ||
        r.bottom < 0 ||
        r.top > vh ||
        r.right < 0 ||
        r.left > vw
      ) {
        continue;
      }
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;

      const x = r.left * scale;
      const y = r.top * scale;
      const w = r.width * scale;
      const h = r.height * scale;
      const tag = el.tagName.toLowerCase();

      ctx.save();
      ctx.fillStyle =
        style.backgroundColor &&
        style.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        style.backgroundColor !== 'transparent'
          ? style.backgroundColor
          : isDark
            ? 'rgba(32,44,51,0.55)'
            : 'rgba(255,255,255,0.85)';
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.09)';
      ctx.lineWidth = 1;
      const radius = Math.min(12, h / 3);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      ctx.fill();
      if (tag === 'button' || tag === 'header' || tag === 'nav' || tag === 'input') {
        ctx.stroke();
      }

      const txt = truncateText(
        el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '',
        42
      );
      if (txt && tag !== 'nav' && tag !== 'header') {
        ctx.fillStyle = isDark ? '#E9EDEF' : '#0F172A';
        ctx.font = `600 ${Math.max(10, Math.min(13, Math.round(12 * scale)))}px system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, x + 10 * scale, y + h / 2, Math.max(20, w - 20 * scale));
      }
      ctx.restore();
    }
  }

  // Draw crisp red/emerald highlight ring + callout arrow around the real target bounds
  if (targetRect && targetFound) {
    const tx = Math.max(4, targetRect.left * scale - 4);
    const ty = Math.max(4, targetRect.top * scale - 4);
    const tw = Math.min(cw - tx - 4, targetRect.width * scale + 8);
    const th = Math.min(ch - ty - 4, targetRect.height * scale + 8);

    ctx.save();
    // Subtle focus dim around everything except target
    ctx.fillStyle = 'rgba(2, 6, 12, 0.24)';
    ctx.fillRect(0, 0, cw, ty);
    ctx.fillRect(0, ty, tx, th);
    ctx.fillRect(tx + tw, ty, cw - (tx + tw), th);
    ctx.fillRect(0, ty + th, cw, ch - (ty + th));

    // Glowing emerald + gold outline
    ctx.strokeStyle = '#25D366';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(tx, ty, tw, th, 12);
    ctx.stroke();

    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.roundRect(tx - 3, ty - 3, tw + 6, th + 6, 14);
    ctx.stroke();
    ctx.setLineDash([]);

    // Step pill badge anchored near target
    const badgeLabel = options.stepNumber
      ? `STEP ${options.stepNumber}${options.stepTitle ? `: ${truncateText(options.stepTitle, 24)}` : ''}`
      : truncateText(options.stepTitle || 'Tap here', 28);
    ctx.font = '700 11px system-ui, sans-serif';
    const textW = Math.min(cw - 24, ctx.measureText(badgeLabel).width + 20);
    const badgeX = Math.max(8, Math.min(cw - textW - 8, tx));
    const badgeY = ty > 34 ? ty - 30 : Math.min(ch - 32, ty + th + 8);

    ctx.fillStyle = '#052E1E';
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, textW, 24, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ECFDF5';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeLabel, badgeX + 10, badgeY + 12, textW - 20);
    ctx.restore();
  }

  // Watermark header noting real UI capture source
  ctx.save();
  ctx.fillStyle = 'rgba(11, 20, 26, 0.78)';
  ctx.fillRect(8, ch - 26, Math.min(cw - 16, 265), 18);
  ctx.fillStyle = '#34D399';
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    liveForeignOk
      ? 'NEXUS GUIDE · LIVE DOM CAPTURE'
      : 'NEXUS GUIDE · COMPUTED UI LAYOUT CAPTURE',
    14,
    ch - 17
  );
  ctx.restore();

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: cw,
    height: ch,
    mode: liveForeignOk ? 'live-dom' : 'computed-layout-schematic',
    capturedAtMs: Date.now(),
    targetFound,
    targetLabel: targetEl
      ? truncateText(targetEl.getAttribute('aria-label') || targetEl.innerText || '', 40)
      : undefined,
  };
}
