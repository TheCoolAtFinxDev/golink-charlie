import React, { useState, useEffect } from 'react';
import ApiService from '../services/api';
import { Calendar, RefreshCw, AlertTriangle, ArrowRight } from 'lucide-react';
import CreateChallengeView from './CreateChallengeView';

export interface Match {
  id: string;
  apiFootballId: number;
  homeTeam: string;
  awayTeam: string;
  startTime: string;
  status: 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'CANCELLED';
  outcome: 'HOME_WIN' | 'AWAY_WIN' | 'DRAW' | null;
}

const MatchesView: React.FC = () => {
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);

  const loadMatches = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await ApiService.getMatches();
      setMatches(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load matches');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMatches();
  }, []);

  const getStatusColor = (status: Match['status']) => {
    switch (status) {
      case 'LIVE':
        return { color: 'var(--red)', bg: 'var(--red-light)', border: 'rgba(239, 68, 68, 0.3)' };
      case 'FINISHED':
        return { color: 'var(--green)', bg: 'var(--green-light)', border: 'rgba(16, 185, 129, 0.3)' };
      case 'CANCELLED':
        return { color: 'var(--text-muted)', bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.1)' };
      default:
        return { color: 'var(--blue)', bg: 'var(--blue-light)', border: 'rgba(59, 130, 246, 0.3)' };
    }
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  if (selectedMatch) {
    return (
      <CreateChallengeView
        match={selectedMatch}
        onClose={() => {
          setSelectedMatch(null);
          loadMatches();
        }}
      />
    );
  }

  return (
    <div className="tab-content animate-fade-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className="section-title">World Cup Fixtures</h2>
        <button
          onClick={loadMatches}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            padding: '4px',
            display: 'flex',
            alignItems: 'center',
          }}
          disabled={loading}
          title="Refresh Matches"
        >
          <RefreshCw size={18} className={loading ? 'spin' : ''} />
        </button>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexGrow: 1, height: '200px' }}>
          <div className="spinner" style={{ width: '30px', height: '30px', borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }}></div>
        </div>
      ) : error ? (
        <div className="alert-box alert-error" style={{ margin: '20px 0' }}>
          <AlertTriangle size={20} />
          <div>{error}</div>
        </div>
      ) : matches.length === 0 ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '48px 20px',
            textAlign: 'center',
            color: 'var(--text-secondary)',
            gap: '12px',
          }}
        >
          <Calendar size={48} style={{ opacity: 0.3 }} />
          <div style={{ fontWeight: 600 }}>No active matches synced</div>
          <div style={{ fontSize: '12px' }}>Matches will appear here once fixtures are fetched from the API.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {matches.map((m) => {
            const colors = getStatusColor(m.status);
            const isClickable = m.status === 'SCHEDULED';
            return (
              <div
                key={m.id}
                onClick={() => isClickable && setSelectedMatch(m)}
                className="card-glass match-card"
                style={{
                  cursor: isClickable ? 'pointer' : 'default',
                  borderColor: colors.border,
                  transition: 'var(--transition-fast)',
                }}
              >
                <div className="match-card-header">
                  <span
                    className="badge-status"
                    style={{
                      color: colors.color,
                      backgroundColor: colors.bg,
                      border: `1px solid ${colors.border}`,
                    }}
                  >
                    {m.status}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-secondary)' }}>
                    <Calendar size={12} />
                    <span>{formatDate(m.startTime)}</span>
                  </div>
                </div>

                <div className="match-teams">
                  <div className="team-column">
                    <span style={{ fontSize: '20px' }}>🏠</span>
                    <span className="team-name">{m.homeTeam}</span>
                    <span className="team-sub" style={{ color: 'var(--blue)' }}>HOME</span>
                  </div>

                  <div className="vs-column">
                    <span>VS</span>
                    {m.outcome && (
                      <span className="outcome-badge">
                        {m.outcome.replace('_', ' ')}
                      </span>
                    )}
                  </div>

                  <div className="team-column">
                    <span style={{ fontSize: '20px' }}>✈️</span>
                    <span className="team-name">{m.awayTeam}</span>
                    <span className="team-sub" style={{ color: 'var(--orange)' }}>AWAY</span>
                  </div>
                </div>

                {isClickable && (
                  <div className="match-action-prompt">
                    <span>Tap to Challenge a Friend</span>
                    <ArrowRight size={14} style={{ marginLeft: '6px' }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MatchesView;
