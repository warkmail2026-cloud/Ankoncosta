import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Flag,
  Globe,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Star,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  adminDeleteCommunityEntity,
  adminResolveGamingReport,
  adminSuspendEntity,
  adminToggleFeatureEntity,
  subscribeGamingCommunities,
  subscribeGamingProfiles,
  subscribeGamingReports,
  subscribeGamingServers,
  subscribeGamingTeams,
} from '../services/gamingCommunityService';
import {
  GamingCommunity,
  GamingProfile,
  GamingReport,
  GamingServer,
  GamingTeam,
} from '../types';

interface CommunityAdminModerationProps {
  adminUid: string;
  onNotify: (msg: string, isErr?: boolean) => void;
}

type ModTab = 'reports' | 'communities' | 'teams' | 'servers' | 'profiles';

export const CommunityAdminModeration: React.FC<CommunityAdminModerationProps> = ({
  adminUid,
  onNotify,
}) => {
  const [tab, setTab] = useState<ModTab>('reports');
  const [search, setSearch] = useState('');
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'reviewed' | 'resolved' | 'dismissed'>('all');
  const [busyKey, setBusyKey] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  const [reports, setReports] = useState<GamingReport[]>([]);
  const [communities, setCommunities] = useState<GamingCommunity[]>([]);
  const [teams, setTeams] = useState<GamingTeam[]>([]);
  const [servers, setServers] = useState<GamingServer[]>([]);
  const [profiles, setProfiles] = useState<GamingProfile[]>([]);

  useEffect(() => {
    const u1 = subscribeGamingReports(adminUid, true, setReports);
    const u2 = subscribeGamingCommunities(adminUid, true, setCommunities);
    const u3 = subscribeGamingTeams(setTeams, true);
    const u4 = subscribeGamingServers(adminUid, true, setServers);
    const u5 = subscribeGamingProfiles(setProfiles, true);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [adminUid]);

  const openReportsCount = useMemo(
    () => reports.filter((r) => r.status === 'open').length,
    [reports]
  );

  const q = search.trim().toLowerCase();

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (reportFilter !== 'all' && r.status !== reportFilter) return false;
      if (!q) return true;
      return (
        r.reason.toLowerCase().includes(q) ||
        (r.targetTitle || '').toLowerCase().includes(q) ||
        r.reportedByName.toLowerCase().includes(q) ||
        r.targetType.toLowerCase().includes(q)
      );
    });
  }, [reports, reportFilter, q]);

  const filteredCommunities = useMemo(
    () =>
      communities.filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          (c.description || '').toLowerCase().includes(q) ||
          (c.inviteCode || '').toLowerCase().includes(q)
      ),
    [communities, q]
  );

  const filteredTeams = useMemo(
    () =>
      teams.filter(
        (t) =>
          !q ||
          t.name.toLowerCase().includes(q) ||
          (t.tag || '').toLowerCase().includes(q)
      ),
    [teams, q]
  );

  const filteredServers = useMemo(
    () =>
      servers.filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          (s.inviteCode || '').toLowerCase().includes(q)
      ),
    [servers, q]
  );

  const filteredProfiles = useMemo(
    () =>
      profiles.filter(
        (p) =>
          !q ||
          p.displayName.toLowerCase().includes(q) ||
          p.gamingUsername.toLowerCase().includes(q)
      ),
    [profiles, q]
  );

  const runModAction = async (key: string, fn: () => Promise<void>, successMsg: string) => {
    setBusyKey(key);
    try {
      await fn();
      onNotify(successMsg);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Moderation action failed.', true);
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-5 text-slate-100">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-[#182229] border border-[#2A3942]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'reports', label: `Reports (${openReportsCount} Open)`, icon: Flag },
            { id: 'communities', label: `Communities (${communities.length})`, icon: Globe },
            { id: 'teams', label: `Teams (${teams.length})`, icon: Users },
            { id: 'servers', label: `Servers (${servers.length})`, icon: Server },
            { id: 'profiles', label: `Player Profiles (${profiles.length})`, icon: UserCheck },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as ModTab)}
                className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                  tab === item.id
                    ? 'bg-emerald-500 text-[#052E1E]'
                    : 'bg-[#0B141A] text-slate-300 hover:text-white border border-[#2A3942]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[210px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search community, team, report..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white placeholder-slate-400"
          />
        </div>
      </div>

      {/* REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-400" /> Community Safety &amp; Reports Queue
            </h4>
            <select
              value={reportFilter}
              onChange={(e) => setReportFilter(e.target.value as typeof reportFilter)}
              className="px-3 py-1.5 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-white"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open Only</option>
              <option value="reviewed">Reviewed</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </div>

          {filteredReports.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#182229] border border-[#2A3942] text-center text-xs text-slate-400">
              No community reports match this filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredReports.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold uppercase text-[10px]">
                        {r.targetType}
                      </span>
                      <span className="font-bold text-white">{r.targetTitle || r.targetId}</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        r.status === 'open'
                          ? 'bg-amber-500/20 text-amber-300'
                          : r.status === 'resolved'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-600/30 text-slate-300'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <p className="text-slate-300">
                    <strong>Reason:</strong> {r.reason} {r.details ? `— ${r.details}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Reported by {r.reportedByName} · {new Date(r.createdAtMs).toLocaleString()}
                  </p>

                  {r.status === 'open' || r.status === 'reviewed' ? (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#2A3942]">
                      <input
                        type="text"
                        value={resolutionNotes[r.id] || ''}
                        onChange={(e) =>
                          setResolutionNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        placeholder="Admin resolution note..."
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                      />
                      <button
                        type="button"
                        disabled={busyKey === `rev_${r.id}`}
                        onClick={() =>
                          void runModAction(
                            `rev_${r.id}`,
                            () =>
                              adminResolveGamingReport(
                                r.id,
                                'reviewed',
                                adminUid,
                                resolutionNotes[r.id] || 'Under admin review'
                              ),
                            'Report marked as reviewed.'
                          )
                        }
                        className="px-3 py-1.5 rounded-xl bg-sky-500/20 text-sky-300 font-bold"
                      >
                        Review
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `res_${r.id}`}
                        onClick={() =>
                          void runModAction(
                            `res_${r.id}`,
                            () =>
                              adminResolveGamingReport(
                                r.id,
                                'resolved',
                                adminUid,
                                resolutionNotes[r.id] || 'Action taken by admin'
                              ),
                            'Report resolved.'
                          )
                        }
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 text-[#052E1E] font-bold"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `dis_${r.id}`}
                        onClick={() =>
                          void runModAction(
                            `dis_${r.id}`,
                            () =>
                              adminResolveGamingReport(
                                r.id,
                                'dismissed',
                                adminUid,
                                resolutionNotes[r.id] || 'No violation found'
                              ),
                            'Report dismissed.'
                          )
                        }
                        className="px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-slate-300 font-bold"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : (
                    r.resolutionNote && (
                      <p className="text-[11px] text-emerald-300">Note: {r.resolutionNote}</p>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* COMMUNITIES */}
      {tab === 'communities' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredCommunities.map((c) => (
            <div
              key={c.id}
              className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-col justify-between gap-3 text-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white truncate">{c.name}</span>
                  <div className="flex items-center gap-1.5">
                    {c.featured && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                        Featured
                      </span>
                    )}
                    {c.suspended && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                        Suspended
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-slate-400 mt-1 line-clamp-2">{c.description}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {c.memberCount} Members · Privacy: {c.privacy} · Code: {c.inviteCode}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#2A3942]">
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `feat_c_${c.id}`,
                      () => adminToggleFeatureEntity('gaming_communities', c.id, !c.featured),
                      c.featured ? 'Removed from featured.' : 'Community featured!'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-300 font-bold inline-flex items-center gap-1"
                >
                  <Star className="w-3 h-3" /> {c.featured ? 'Unfeature' : 'Feature'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `susp_c_${c.id}`,
                      () =>
                        adminSuspendEntity(
                          'gaming_communities',
                          c.id,
                          !c.suspended,
                          !c.suspended ? 'Suspended by Admin' : ''
                        ),
                      c.suspended ? 'Community restored.' : 'Community suspended.'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 text-sky-300 font-bold inline-flex items-center gap-1"
                >
                  <Ban className="w-3 h-3" /> {c.suspended ? 'Unsuspend' : 'Suspend'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `del_c_${c.id}`,
                      () => adminDeleteCommunityEntity('gaming_communities', c.id),
                      'Community deleted.'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 font-bold inline-flex items-center gap-1 ml-auto"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TEAMS */}
      {tab === 'teams' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredTeams.map((t) => (
            <div
              key={t.id}
              className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-col justify-between gap-3 text-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white truncate">
                    [{t.tag}] {t.name}
                  </span>
                  {t.suspended && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                      Suspended
                    </span>
                  )}
                </div>
                <p className="text-slate-400 mt-1 line-clamp-2">{t.description}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {t.memberCount} Members · {t.wins} Wins · {t.totalXp} XP
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#2A3942]">
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `feat_t_${t.id}`,
                      () => adminToggleFeatureEntity('gaming_teams', t.id, !t.featured),
                      t.featured ? 'Removed from featured.' : 'Team featured!'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-300 font-bold inline-flex items-center gap-1"
                >
                  <Star className="w-3 h-3" /> {t.featured ? 'Unfeature' : 'Feature'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `susp_t_${t.id}`,
                      () => adminSuspendEntity('gaming_teams', t.id, !t.suspended),
                      t.suspended ? 'Team restored.' : 'Team suspended.'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 text-sky-300 font-bold inline-flex items-center gap-1"
                >
                  <Ban className="w-3 h-3" /> {t.suspended ? 'Unsuspend' : 'Suspend'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `del_t_${t.id}`,
                      () => adminDeleteCommunityEntity('gaming_teams', t.id),
                      'Team deleted.'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 font-bold inline-flex items-center gap-1 ml-auto"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SERVERS */}
      {tab === 'servers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredServers.map((s) => (
            <div
              key={s.id}
              className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-col justify-between gap-3 text-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white truncate">{s.name}</span>
                  {s.suspended && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                      Suspended
                    </span>
                  )}
                </div>
                <p className="text-slate-400 mt-1 line-clamp-2">{s.description}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {s.memberCount} Members · {s.isPublic ? 'Public' : 'Private'} · Invite: {s.inviteCode}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#2A3942]">
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `feat_s_${s.id}`,
                      () => adminToggleFeatureEntity('gaming_servers', s.id, !s.featured),
                      s.featured ? 'Removed from featured.' : 'Server featured!'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-300 font-bold inline-flex items-center gap-1"
                >
                  <Star className="w-3 h-3" /> {s.featured ? 'Unfeature' : 'Feature'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `susp_s_${s.id}`,
                      () => adminSuspendEntity('gaming_servers', s.id, !s.suspended),
                      s.suspended ? 'Server restored.' : 'Server suspended.'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 text-sky-300 font-bold inline-flex items-center gap-1"
                >
                  <Ban className="w-3 h-3" /> {s.suspended ? 'Unsuspend' : 'Suspend'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runModAction(
                      `del_s_${s.id}`,
                      () => adminDeleteCommunityEntity('gaming_servers', s.id),
                      'Server deleted.'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 font-bold inline-flex items-center gap-1 ml-auto"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* PROFILES */}
      {tab === 'profiles' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredProfiles.map((p) => (
            <div
              key={p.uid}
              className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] flex items-center justify-between gap-3 text-xs"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">
                  {p.displayName}{' '}
                  <span className="text-xs font-normal text-slate-400">@{p.gamingUsername}</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Lv.{p.level} · {p.xp} XP · {p.tournamentsWon} Wins
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void runModAction(
                    `susp_p_${p.uid}`,
                    () => adminSuspendEntity('gaming_profiles', p.uid, !p.suspended),
                    p.suspended ? 'Player profile restored.' : 'Player profile suspended.'
                  )
                }
                className={`px-3 py-1.5 rounded-xl font-bold shrink-0 ${
                  p.suspended
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {p.suspended ? 'Unsuspend' : 'Suspend'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
