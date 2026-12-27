import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";
import { type UserRole, type User } from "./types";

interface AuthContextType {
  role: UserRole;
  user: User | null;
  setRole: (role: UserRole) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
  updateLocalUser: (patch: Partial<User>) => void;
  isLoading: boolean;
  isHydrated: boolean;
  showProfileSetup: boolean;
  setShowProfileSetup: (show: boolean) => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

const TOKEN_KEY = "auth_token";
const USER_CACHE_KEY = "accessed_cached_user";

function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

function getCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function setCachedUser(user: User) {
  try {
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage quota errors
  }
}

function clearCachedUser() {
  localStorage.removeItem(USER_CACHE_KEY);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => (getToken() ? getCachedUser() : null));
  const [isLoading, setIsLoading] = useState(true);
  const [isHydrated, setIsHydrated] = useState(false);
  const [showProfileSetup, setShowProfileSetup] = useState(false);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    const token = getToken();
    if (!token) {
      clearCachedUser();
      setUser(null);
      return null;
    }
    try {
      const res = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const userData = await res.json();
        setCachedUser(userData);
        setUser(userData);
        return userData;
      }
      if (res.status === 401 || res.status === 403) {
        clearToken();
        clearCachedUser();
        setUser(null);
        return null;
      }
      return getCachedUser();
    } catch {
      // Offline / network error: preserve cached session instead of logging the user out
      const cached = getCachedUser();
      if (cached) setUser(cached);
      return cached;
    }
  }, []);

  const updateLocalUser = useCallback((patch: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      setCachedUser(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      clearCachedUser();
      setIsLoading(false);
      setIsHydrated(true);
      return;
    }

    const cached = getCachedUser();
    if (cached) {
      setUser(cached);
    }

    if (typeof navigator !== "undefined" && !navigator.onLine && cached) {
      setIsLoading(false);
      setIsHydrated(true);
      return;
    }

    fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (res.ok) {
          const userData = await res.json();
          setCachedUser(userData);
          setUser(userData);
        } else if (res.status === 401 || res.status === 403) {
          clearToken();
          clearCachedUser();
          setUser(null);
        }
      })
      .catch(() => {
        // Offline or transient network failure: keep cached session active
        if (!cached) {
          setUser(null);
        }
      })
      .finally(() => {
        setIsLoading(false);
        setIsHydrated(true);
      });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.message || "Login failed");
    }

    setToken(data.token);
    setCachedUser(data.user);
    setUser(data.user);
  }, []);

  const logout = useCallback(async () => {
    const token = getToken();
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    } catch {
      // Logout endpoint is best-effort
    }
    clearToken();
    clearCachedUser();
    setUser(null);
  }, []);

  const setRole = useCallback((_role: UserRole) => {
    // Role comes strictly from the authenticated user record.
  }, []);

  const role: UserRole = (user?.role as UserRole) || "student";

  return (
    <AuthContext.Provider
      value={{
        role,
        user,
        setRole,
        login,
        logout,
        refreshUser,
        updateLocalUser,
        isLoading,
        isHydrated,
        showProfileSetup,
        setShowProfileSetup,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
