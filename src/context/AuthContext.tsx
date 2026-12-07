import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, Workspace } from '../types/index.ts';
import { api } from '../api/client.ts';

interface AuthContextType {
  user: User | null;
  workspace: Workspace | null;
  workspaces: Workspace[];
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  login: (email: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  register: (name: string, email: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  updateWorkspaceSettings: (settings: any) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Initialize session on mount
  useEffect(() => {
    async function initSession() {
      // Attempt to restore session using stored token or HttpOnly cookie
      const res = await api.getCurrentUser();
      if (res.success && res.data) {
        setUser(res.data.user);
        setWorkspace(res.data.workspace);

        // Fetch workspaces list from MongoDB
        const wsRes = await api.listWorkspaces();
        if (wsRes.success && wsRes.data) {
          setWorkspaces(wsRes.data);
        }
      } else {
        // Expired or invalid token / no active cookie session
        api.setToken(null);
        setUser(null);
        setWorkspace(null);
      }
      setIsLoading(false);
    }

    initSession();
  }, []);

  const login = async (email: string, pass: string) => {
    setError(null);
    setIsLoading(true);
    const res = await api.login({ email, password: pass });
    setIsLoading(false);

    if (res.success && res.data) {
      api.setToken(res.data.token);
      setUser(res.data.user);
      setWorkspace(res.data.workspace);

      // Refresh workspaces list
      const wsRes = await api.listWorkspaces();
      if (wsRes.success && wsRes.data) {
        setWorkspaces(wsRes.data);
      }
      return { success: true };
    } else {
      const errMsg = res.error?.message || 'Login failed. Please check credentials.';
      setError(errMsg);
      return { success: false, error: errMsg };
    }
  };

  const register = async (name: string, email: string, pass: string) => {
    setError(null);
    setIsLoading(true);
    const res = await api.register({ name, email, password: pass });
    setIsLoading(false);

    if (res.success && res.data) {
      api.setToken(res.data.token);
      setUser(res.data.user);
      setWorkspace(res.data.workspace);

      const wsRes = await api.listWorkspaces();
      if (wsRes.success && wsRes.data) {
        setWorkspaces(wsRes.data);
      }
      return { success: true };
    } else {
      const errMsg = res.error?.message || 'Registration failed.';
      setError(errMsg);
      return { success: false, error: errMsg };
    }
  };

  const logout = async () => {
    await api.logout().catch(() => {});
    api.setToken(null);
    setUser(null);
    setWorkspace(null);
    setWorkspaces([]);
  };

  const switchWorkspace = async (workspaceId: string) => {
    // 1. Fetch target workspace from MongoDB
    const res = await api.getWorkspace(workspaceId);
    if (res.success && res.data) {
      setWorkspace(res.data);
      if (user) {
        setUser({ ...user, activeWorkspaceId: workspaceId });
      }
      // 2. Persist activeWorkspaceId preference in MongoDB User profile
      await api.updateProfile({ activeWorkspaceId: workspaceId });
    }
  };

  const refreshWorkspace = async () => {
    if (!workspace) return;
    const res = await api.getWorkspace(workspace.id);
    if (res.success && res.data) {
      setWorkspace(res.data);
    }
  };

  const updateWorkspaceSettings = async (settings: any) => {
    if (!workspace) return;
    const res = await api.updateWorkspace(workspace.id, { settings });
    if (res.success && res.data) {
      setWorkspace(res.data);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        workspace,
        workspaces,
        isAuthenticated: !!user,
        isLoading,
        error,
        login,
        register,
        logout,
        switchWorkspace,
        refreshWorkspace,
        updateWorkspaceSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
