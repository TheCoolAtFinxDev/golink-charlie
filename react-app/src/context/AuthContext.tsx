import React, { createContext, useContext, useState, useEffect } from 'react';
import ApiService from '../services/api';

interface User {
  id: string;
  email: string;
  username: string;
  winningsBalance: number;
  createdAt: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  loggedIn: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshUser = async () => {
    try {
      const userProfile = await ApiService.getMe();
      setUser(userProfile);
    } catch (err) {
      console.error('Failed to refresh user profile:', err);
      // If we get an auth error, we might want to log out
      logout();
    }
  };

  const checkAuth = async () => {
    const token = localStorage.getItem('auth_token');
    if (token) {
      try {
        const userProfile = await ApiService.getMe();
        setUser(userProfile);
      } catch (err) {
        console.error('Initial auth check failed:', err);
        ApiService.clearToken();
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    checkAuth();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await ApiService.login(email, password);
    ApiService.saveToken(res.token);
    setUser(res.user);
  };

  const register = async (email: string, username: string, password: string) => {
    const res = await ApiService.register(email, username, password);
    ApiService.saveToken(res.token);
    setUser(res.user);
  };

  const logout = () => {
    ApiService.clearToken();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        loggedIn: !!user,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
