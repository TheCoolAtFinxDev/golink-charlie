import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Trophy, Mail, Lock, User as UserIcon, AlertCircle } from 'lucide-react';

const AuthView: React.FC = () => {
  const { login, register } = useAuth();
  const [isLogin, setIsLogin] = useState<boolean>(true);
  const [email, setEmail] = useState<string>('');
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedUsername = username.trim();

    if (!trimmedEmail || !password) {
      setError('Email and password are required');
      return;
    }

    if (!isLogin && !trimmedUsername) {
      setError('Username is required');
      return;
    }

    setLoading(true);
    try {
      if (isLogin) {
        await login(trimmedEmail, password);
      } else {
        await register(trimmedEmail, trimmedUsername, password);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const switchTab = (loginTab: boolean) => {
    setIsLogin(loginTab);
    setError(null);
  };

  return (
    <div className="tab-content animate-fade-in" style={{ justifyContent: 'center', height: '100%', padding: '24px 0' }}>
      <div style={{ textAlign: 'center', marginBottom: '32px' }}>
        <div
          className="logo-circle"
          style={{
            width: '80px',
            height: '80px',
            margin: '0 auto 16px auto',
            boxShadow: 'var(--shadow-glow)',
          }}
        >
          <Trophy size={40} />
        </div>
        <h1 className="app-title" style={{ fontSize: '28px', color: 'var(--primary)' }}>
          GoLink Challenge
        </h1>
        <p className="welcome-label" style={{ marginTop: '4px' }}>
          World Cup MVP Betting
        </p>
      </div>

      <div className="card-glass" style={{ padding: '0px', overflow: 'hidden' }}>
        {/* Tab Header */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid var(--border-glass)',
            backgroundColor: 'rgba(0, 0, 0, 0.2)',
          }}
        >
          <button
            type="button"
            onClick={() => switchTab(true)}
            style={{
              flex: 1,
              height: '50px',
              background: 'none',
              border: 'none',
              borderBottom: isLogin ? '2px solid var(--primary)' : 'none',
              color: isLogin ? 'var(--primary)' : 'var(--text-secondary)',
              fontWeight: 700,
              fontSize: '15px',
              cursor: 'pointer',
              fontFamily: 'var(--font-family)',
              transition: 'var(--transition-fast)',
            }}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => switchTab(false)}
            style={{
              flex: 1,
              height: '50px',
              background: 'none',
              border: 'none',
              borderBottom: !isLogin ? '2px solid var(--primary)' : 'none',
              color: !isLogin ? 'var(--primary)' : 'var(--text-secondary)',
              fontWeight: 700,
              fontSize: '15px',
              cursor: 'pointer',
              fontFamily: 'var(--font-family)',
              transition: 'var(--transition-fast)',
            }}
          >
            Register
          </button>
        </div>

        {/* Tab Body */}
        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          <div className="form-group">
            <label className="form-label">Email</label>
            <div className="form-input-with-icon">
              <span className="form-input-icon">
                <Mail size={18} />
              </span>
              <input
                type="email"
                className="form-input"
                placeholder="email@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          {!isLogin && (
            <div className="form-group animate-fade-in">
              <label className="form-label">Username</label>
              <div className="form-input-with-icon">
                <span className="form-input-icon">
                  <UserIcon size={18} />
                </span>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Choose username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required={!isLogin}
                />
              </div>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Password</label>
            <div className="form-input-with-icon">
              <span className="form-input-icon">
                <Lock size={18} />
              </span>
              <input
                type="password"
                className="form-input"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </div>

          {error && (
            <div className="alert-box alert-error animate-fade-in" style={{ marginTop: '12px', marginBottom: '16px' }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>{error}</div>
            </div>
          )}

          <button type="submit" className="btn btn-primary" style={{ marginTop: '12px' }} disabled={loading}>
            {loading ? <div className="spinner"></div> : isLogin ? 'Login' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default AuthView;
