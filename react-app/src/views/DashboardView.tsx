import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import ApiService from '../services/api';
import {
  Wallet,
  Play,
  Award,
  Info,
  Users,
  Search,
  UserPlus,
  UserCheck,
  Check,
  X,
  RefreshCw,
} from 'lucide-react';

interface Friend {
  id: string;
  username: string;
}

interface FriendRequest {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: string;
  requester: {
    id: string;
    username: string;
  };
}

interface DashboardViewProps {
  onTabChange: (tabIndex: number) => void;
}

const DashboardView: React.FC<DashboardViewProps> = ({ onTabChange }) => {
  const { user, refreshUser } = useAuth();
  const [friends, setFriends] = useState<Friend[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [loadingFriends, setLoadingFriends] = useState<boolean>(true);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);

  const loadFriendsData = async () => {
    try {
      const [friendsList, requestsList] = await Promise.all([
        ApiService.getFriends(),
        ApiService.getFriendRequests(),
      ]);
      setFriends(friendsList);
      setRequests(requestsList);
    } catch (err: any) {
      console.error('Failed to load friends:', err);
    } finally {
      setLoadingFriends(false);
    }
  };

  useEffect(() => {
    loadFriendsData();
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchMsg(null);
    try {
      const results = await ApiService.searchUsers(searchQuery.trim());
      setSearchResults(results);
      if (results.length === 0) {
        setSearchMsg('No users found.');
      }
    } catch (err: any) {
      setSearchMsg(err.message || 'Search failed');
    }
  };

  const handleSendRequest = async (targetId: string) => {
    try {
      await ApiService.sendFriendRequest(targetId);
      // Remove from search results or mark as pending
      setSearchResults((prev) =>
        prev.map((u) => (u.id === targetId ? { ...u, requestSent: true } : u))
      );
      loadFriendsData();
    } catch (err: any) {
      alert(err.message || 'Failed to send request');
    }
  };

  const handleRespondRequest = async (requestId: string, action: 'ACCEPTED' | 'REJECTED') => {
    try {
      await ApiService.respondFriendRequest(requestId, action);
      loadFriendsData();
      refreshUser(); // update winningsBalance if affected
    } catch (err: any) {
      alert(err.message || 'Failed to respond to request');
    }
  };

  const balance = user ? user.winningsBalance.toFixed(2) : '0.00';
  const username = user ? user.username : '...';

  return (
    <div className="tab-content animate-fade-in">
      {/* Header Profile Summary */}
      <div>
        <div className="welcome-label">Welcome back,</div>
        <div className="welcome-name">{username}</div>
      </div>

      {/* Balance Hero Card */}
      <div className="balance-hero">
        <div className="balance-hero-header">
          <Wallet size={18} />
          <span>Available Balance</span>
        </div>
        <div className="balance-hero-amount">M {balance}</div>
        <div className="balance-hero-footer">Lesotho Maloti</div>
      </div>

      {/* Quick Actions Grid */}
      <div>
        <h3 className="section-title" style={{ fontSize: '15px', marginBottom: '10px' }}>
          Quick Actions
        </h3>
        <div className="actions-grid">
          <div
            className="action-card"
            onClick={() => onTabChange(3)} // Index 3 is Wallet
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              color: 'var(--green)',
            }}
          >
            <Wallet size={24} />
            <span style={{ fontSize: '11px', fontWeight: 'bold' }}>Deposit</span>
          </div>

          <div
            className="action-card"
            onClick={() => onTabChange(1)} // Index 1 is Matches
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.25)',
              color: 'var(--orange)',
            }}
          >
            <Play size={24} />
            <span style={{ fontSize: '11px', fontWeight: 'bold' }}>View Matches</span>
          </div>

          <div
            className="action-card"
            onClick={() => onTabChange(2)} // Index 2 is Challenges
            style={{
              backgroundColor: 'rgba(108, 99, 255, 0.12)',
              border: '1px solid rgba(108, 99, 255, 0.25)',
              color: 'var(--primary)',
            }}
          >
            <Award size={24} />
            <span style={{ fontSize: '11px', fontWeight: 'bold' }}>Challenges</span>
          </div>
        </div>
      </div>

      {/* Help Banner */}
      <div className="alert-box alert-info">
        <Info size={20} style={{ flexShrink: 0, color: 'var(--primary)' }} />
        <div style={{ fontSize: '13px', lineHeight: '1.4' }}>
          Deposit funds to start creating challenges with your friends!
        </div>
      </div>

      {/* Friends & Social Area */}
      <div className="card-glass" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={20} style={{ color: 'var(--primary)' }} />
            <h3 className="section-title" style={{ margin: 0, fontSize: '16px' }}>
              Friends & Opponents
            </h3>
          </div>
          <button
            onClick={loadFriendsData}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
            title="Refresh Friends"
          >
            <RefreshCw size={16} />
          </button>
        </div>

        {/* Incoming Friend Requests Alert Panel */}
        {requests.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <span style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--orange)' }}>
              Pending Requests ({requests.length})
            </span>
            {requests.map((req) => (
              <div
                key={req.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 12px',
                  backgroundColor: 'rgba(245, 158, 11, 0.08)',
                  borderRadius: '10px',
                  border: '1px solid rgba(245, 158, 11, 0.2)',
                }}
              >
                <span style={{ fontSize: '13px', fontWeight: 600 }}>{req.requester.username}</span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    onClick={() => handleRespondRequest(req.id, 'ACCEPTED')}
                    style={{
                      padding: '4px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--green)',
                      border: 'none',
                      color: 'white',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    <Check size={14} />
                  </button>
                  <button
                    onClick={() => handleRespondRequest(req.id, 'REJECTED')}
                    style={{
                      padding: '4px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--red)',
                      border: 'none',
                      color: 'white',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Friend Search Form */}
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: '8px' }}>
          <div style={{ flexGrow: 1, position: 'relative' }}>
            <input
              type="text"
              placeholder="Search user by name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="form-input"
              style={{ height: '40px', paddingLeft: '36px', fontSize: '13px' }}
            />
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-secondary)',
              }}
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: 'auto', height: '40px', padding: '0 16px', fontSize: '13px' }}
          >
            Find
          </button>
        </form>

        {/* Friend Search Results */}
        {searchResults.length > 0 && (
          <div
            style={{
              maxHeight: '150px',
              overflowY: 'auto',
              border: '1px solid var(--border-glass)',
              borderRadius: '8px',
              padding: '6px',
            }}
          >
            {searchResults.map((u) => (
              <div
                key={u.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 10px',
                  borderRadius: '6px',
                }}
                className="search-row"
              >
                <span style={{ fontSize: '13px' }}>{u.username}</span>
                {u.requestSent ? (
                  <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Sent</span>
                ) : (
                  <button
                    onClick={() => handleSendRequest(u.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                    }}
                  >
                    <UserPlus size={14} /> Add
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {searchMsg && (
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', textAlign: 'center' }}>
            {searchMsg}
          </div>
        )}

        {/* Existing Friends List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-secondary)' }}>
            My Friends ({friends.length})
          </span>

          {loadingFriends ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '12px' }}>
              <div className="spinner" style={{ borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }}></div>
            </div>
          ) : friends.length === 0 ? (
            <div
              style={{
                fontSize: '12px',
                color: 'var(--orange)',
                textAlign: 'center',
                padding: '12px',
                backgroundColor: 'rgba(245, 158, 11, 0.05)',
                border: '1px dashed rgba(245, 158, 11, 0.2)',
                borderRadius: '8px',
              }}
            >
              No friends yet. Add opponents to start challenge matching!
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '8px',
                maxHeight: '160px',
                overflowY: 'auto',
              }}
            >
              {friends.map((f) => (
                <div
                  key={f.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid var(--border-glass)',
                  }}
                >
                  <UserCheck size={14} style={{ color: 'var(--green)' }} />
                  <span style={{ fontSize: '13px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {f.username}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DashboardView;
