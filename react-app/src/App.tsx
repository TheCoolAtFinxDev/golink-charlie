import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthView from './views/AuthView';
import DashboardView from './views/DashboardView';
import MatchesView from './views/MatchesView';
import ChallengesView from './views/ChallengesView';
import WalletView from './views/WalletView';
import AdminView from './views/AdminView';
import {
  Trophy,
  Home,
  CircleDot,
  Award,
  Wallet,
  Settings,
  LogOut,
} from 'lucide-react';
import './App.css';

const AppContent: React.FC = () => {
  const { user, loading, loggedIn, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<number>(0);

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100vh',
          backgroundColor: '#0a0a14',
          color: 'white',
          fontFamily: 'Outfit, sans-serif',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <div className="spinner" style={{ width: '40px', height: '40px', borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }}></div>
          <span style={{ fontSize: '14px', fontWeight: 600 }}>Loading GoLink...</span>
        </div>
      </div>
    );
  }

  // Active view selector
  const renderView = () => {
    switch (activeTab) {
      case 0:
        return <DashboardView onTabChange={setActiveTab} />;
      case 1:
        return <MatchesView />;
      case 2:
        return <ChallengesView />;
      case 3:
        return <WalletView />;
      case 4:
        return <AdminView />;
      default:
        return <DashboardView onTabChange={setActiveTab} />;
    }
  };

  const balance = user ? user.winningsBalance.toFixed(2) : '0.00';

  return (
    <div className="app-viewport">
      {loggedIn && (
        <header className="app-header">
          <div className="logo-container">
            <div className="logo-circle">
              <Trophy size={16} />
            </div>
            <span className="app-title">GoLink</span>
          </div>

          <div className="header-actions">
            <div className="balance-badge">M {balance}</div>
            <button className="btn-icon-logout" onClick={logout} title="Logout">
              <LogOut size={18} />
            </button>
          </div>
        </header>
      )}

      <main className="app-content">
        {loggedIn ? renderView() : <AuthView />}
      </main>

      {loggedIn && (
        <nav className="bottom-nav">
          <button
            onClick={() => setActiveTab(0)}
            className={`nav-item ${activeTab === 0 ? 'active' : ''}`}
          >
            <Home size={20} />
            <span>Home</span>
          </button>
          <button
            onClick={() => setActiveTab(1)}
            className={`nav-item ${activeTab === 1 ? 'active' : ''}`}
          >
            <CircleDot size={20} />
            <span>Matches</span>
          </button>
          <button
            onClick={() => setActiveTab(2)}
            className={`nav-item ${activeTab === 2 ? 'active' : ''}`}
          >
            <Award size={20} />
            <span>Challenges</span>
          </button>
          <button
            onClick={() => setActiveTab(3)}
            className={`nav-item ${activeTab === 3 ? 'active' : ''}`}
          >
            <Wallet size={20} />
            <span>Wallet</span>
          </button>
          <button
            onClick={() => setActiveTab(4)}
            className={`nav-item ${activeTab === 4 ? 'active' : ''}`}
          >
            <Settings size={20} />
            <span>Admin</span>
          </button>
        </nav>
      )}
    </div>
  );
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
};

export default App;
