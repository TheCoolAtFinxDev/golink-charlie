import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import ApiService from '../services/api';
import type { Match } from './MatchesView';
import { ArrowLeft, Users, Send, AlertTriangle, AlertCircle } from 'lucide-react';

interface CreateChallengeViewProps {
  match: Match;
  onClose: () => void;
}

interface Friend {
  id: string;
  username: string;
}

const CreateChallengeView: React.FC<CreateChallengeViewProps> = ({ match, onClose }) => {
  const { user, refreshUser } = useAuth();
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selectedFriendId, setSelectedFriendId] = useState<string>('');
  const [prediction, setPrediction] = useState<string>('HOME_WIN');
  const [wager, setWager] = useState<string>('10'); // Default wager
  const [loadingFriends, setLoadingFriends] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<boolean>(false);

  useEffect(() => {
    const fetchFriends = async () => {
      try {
        const list = await ApiService.getFriends();
        setFriends(list);
        if (list.length > 0) {
          setSelectedFriendId(list[0].id);
        }
      } catch (err) {
        console.error('Failed to load friends for challenge:', err);
      } finally {
        setLoadingFriends(false);
      }
    };
    fetchFriends();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedFriendId) {
      setError('Please select a friend to challenge');
      return;
    }

    const wagerAmount = parseFloat(wager);
    if (isNaN(wagerAmount) || wagerAmount <= 0) {
      setError('Please enter a wager amount greater than 0');
      return;
    }

    if (user && user.winningsBalance < wagerAmount) {
      setError(`Insufficient balance. You have M ${user.winningsBalance.toFixed(2)} available.`);
      return;
    }

    setSubmitting(true);
    try {
      await ApiService.createChallenge(selectedFriendId, match.id, prediction, wagerAmount);
      await refreshUser();
      setSuccess(true);
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err: any) {
      setError(err.message || 'Failed to create challenge');
      setSubmitting(false);
    }
  };

  const predictions = [
    { key: 'HOME_WIN', label: '🏠 Home Win', desc: match.homeTeam },
    { key: 'DRAW', label: '🤝 Draw', desc: 'Even Match' },
    { key: 'AWAY_WIN', label: '✈️ Away Win', desc: match.awayTeam },
  ];

  return (
    <div className="tab-content animate-fade-in">
      {/* Header back navigation */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <button
          onClick={onClose}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-primary)',
            cursor: 'pointer',
            padding: '6px',
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            backgroundColor: 'rgba(255,255,255,0.05)',
          }}
        >
          <ArrowLeft size={18} />
        </button>
        <h2 className="section-title" style={{ margin: 0 }}>Create Challenge</h2>
      </div>

      {/* Match Header Board */}
      <div
        className="card-glass"
        style={{
          background: 'linear-gradient(135deg, rgba(108, 99, 255, 0.1) 0%, rgba(181, 23, 158, 0.05) 100%)',
          borderColor: 'var(--primary-light)',
          textAlign: 'center',
          padding: '24px 16px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ flex: 1, fontWeight: 'bold', fontSize: '15px' }}>{match.homeTeam}</div>
          <div style={{ padding: '0 12px', fontWeight: 900, color: 'var(--text-muted)' }}>VS</div>
          <div style={{ flex: 1, fontWeight: 'bold', fontSize: '15px' }}>{match.awayTeam}</div>
        </div>
      </div>

      {success ? (
        <div className="alert-box alert-success animate-fade-in" style={{ padding: '24px', textAlign: 'center', justifyContent: 'center', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontSize: '32px' }}>🏆</div>
          <div style={{ fontWeight: 'bold', fontSize: '16px' }}>Challenge Sent!</div>
          <div style={{ fontSize: '12px' }}>Waiting for opponent response. Pager locking has been applied.</div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Opponent selection */}
          <div className="form-group">
            <label className="form-label">Select Opponent</label>
            {loadingFriends ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)' }}>
                <div className="spinner" style={{ width: '16px', height: '16px' }}></div>
                <span style={{ fontSize: '13px' }}>Loading friends...</span>
              </div>
            ) : friends.length === 0 ? (
              <div
                className="alert-box animate-fade-in"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.05)',
                  border: '1px solid rgba(245, 158, 11, 0.15)',
                  color: 'var(--orange)',
                  fontSize: '13px',
                }}
              >
                <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                <div>No friends approved. Go to Home to find and add friends.</div>
              </div>
            ) : (
              <div style={{ position: 'relative' }}>
                <select
                  value={selectedFriendId}
                  onChange={(e) => setSelectedFriendId(e.target.value)}
                  className="form-input"
                  style={{
                    appearance: 'none',
                    paddingRight: '40px',
                    cursor: 'pointer',
                    backgroundColor: 'var(--bg-nav)',
                  }}
                >
                  {friends.map((f) => (
                    <option key={f.id} value={f.id} style={{ backgroundColor: 'var(--bg-nav)' }}>
                      {f.username}
                    </option>
                  ))}
                </select>
                <Users
                  size={16}
                  style={{
                    position: 'absolute',
                    right: '16px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    pointerEvents: 'none',
                    color: 'var(--text-secondary)',
                  }}
                />
              </div>
            )}
          </div>

          {/* Prediction picker */}
          <div className="form-group">
            <label className="form-label">Your Prediction</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              {predictions.map((p) => {
                const isSelected = prediction === p.key;
                return (
                  <div
                    key={p.key}
                    onClick={() => setPrediction(p.key)}
                    style={{
                      flex: 1,
                      padding: '12px 6px',
                      borderRadius: '12px',
                      backgroundColor: isSelected ? 'var(--primary)' : 'rgba(255,255,255,0.03)',
                      border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border-glass)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px',
                      transition: 'var(--transition-fast)',
                    }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: 'bold', color: isSelected ? 'white' : 'var(--text-primary)' }}>
                      {p.label}
                    </span>
                    <span
                      style={{
                        fontSize: '9px',
                        color: isSelected ? 'rgba(255,255,255,0.8)' : 'var(--text-secondary)',
                        maxWidth: '85px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {p.desc}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Wager amount */}
          <div className="form-group">
            <label className="form-label">Wager Amount (M)</label>
            <input
              type="number"
              min="1"
              step="any"
              value={wager}
              onChange={(e) => setWager(e.target.value)}
              className="form-input"
              placeholder="0.00"
              required
            />
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              If you win, you receive double the pot minus 10% platform fee. Locks funds instantly.
            </div>
          </div>

          {error && (
            <div className="alert-box alert-error animate-fade-in">
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>{error}</div>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ marginTop: '10px' }}
            disabled={submitting || friends.length === 0}
          >
            {submitting ? (
              <div className="spinner"></div>
            ) : (
              <>
                <Send size={16} />
                <span>Send Challenge 🏆</span>
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
};

export default CreateChallengeView;
