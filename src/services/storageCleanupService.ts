import { ref, deleteObject } from 'firebase/storage';
import { storage, auth } from '../firebase';

export async function deleteMediaAssetByUrl(fileUrl: string): Promise<boolean> {
  if (!fileUrl || typeof fileUrl !== 'string') return false;
  const trimmed = fileUrl.trim();

  // Handle Firebase Storage HTTPS download URLs or gs:// URIs
  if (trimmed.includes('firebasestorage.googleapis.com') || trimmed.startsWith('gs://')) {
    try {
      let storageRef;
      if (trimmed.startsWith('gs://')) {
        storageRef = ref(storage, trimmed);
      } else {
        // Parse public download URL
        const marker = '/o/';
        const idx = trimmed.indexOf(marker);
        if (idx !== -1) {
          const pathPart = trimmed.slice(idx + marker.length).split('?')[0];
          const decodedPath = decodeURIComponent(pathPart);
          storageRef = ref(storage, decodedPath);
        } else {
          storageRef = ref(storage, trimmed);
        }
      }
      await deleteObject(storageRef);
      return true;
    } catch (err) {
      console.warn('[StorageCleanup] Firebase storage deletion warning:', err);
    }
  }

  // Handle server hybrid storage (R2/Supabase) via API endpoint
  if (trimmed.includes('/api/') || trimmed.includes('.r2.cloudflarestorage.com') || trimmed.includes('.supabase.co')) {
    try {
      const currentUser = auth.currentUser;
      const token = currentUser ? await currentUser.getIdToken().catch(() => '') : '';
      // Extract object key if present in URL
      const urlObj = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed}`);
      const pathname = urlObj.pathname.replace(/^\/+/, '');
      
      const res = await fetch('/api/storage/object', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ objectKey: pathname }),
      });
      return res.ok;
    } catch (err) {
      console.warn('[StorageCleanup] Hybrid storage deletion warning:', err);
    }
  }

  return false;
}
