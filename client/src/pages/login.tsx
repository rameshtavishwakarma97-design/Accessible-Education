import { useState } from "react";
import { useLocation, Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Accessibility, ArrowLeft, BookOpen, Eye, EyeOff, GraduationCap, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

const DEMO_ACCOUNTS = [
  { role: "Admin", email: "priya.patel@university.edu", icon: ShieldCheck },
  { role: "Teacher", email: "anand.rao@university.edu", icon: BookOpen },
  { role: "Student", email: "maya.sharma@university.edu", icon: GraduationCap },
] as const;

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError("Please enter both email and password.");
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      await login(email, password);
      const token = localStorage.getItem("auth_token");
      if (token) {
        const res = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const userData = await res.json();
          if (userData.role === "admin") {
            setLocation("/admin/dashboard");
          } else if (userData.role === "teacher") {
            setLocation("/teacher/dashboard");
          } else {
            setLocation("/student/dashboard");
          }
          return;
        }
      }
      setLocation("/student/dashboard");
    } catch (err: any) {
      setError(err.message || "Login failed. Please check your credentials.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f7f9fa] text-[#1f3038]">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#5d6b72] hover:text-[#1f3038] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Home
          </Link>
        </div>

        <Card className="rounded-xl border border-[#1f3038]/12 bg-white shadow-sm">
          <CardContent className="p-8">
            <div className="flex flex-col items-center gap-2 mb-8">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1f3038] text-white">
                <Accessibility className="h-6 w-6" />
              </div>
              <h1
                className="text-2xl font-medium tracking-tight text-[#1f3038]"
                style={{ fontFamily: "var(--font-serif)" }}
                data-testid="text-login-title"
              >
                Sign in to AccessEd
              </h1>
              <p className="text-sm text-[#5d6b72]">
                Choose a demo workspace or enter your institute credentials
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  placeholder="you@university.edu"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError("");
                  }}
                  disabled={isLoading}
                  aria-invalid={!!error}
                  aria-describedby={error ? "login-error" : undefined}
                  data-testid="input-email"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError("");
                    }}
                    disabled={isLoading}
                    aria-invalid={!!error}
                    aria-describedby={error ? "login-error" : undefined}
                    data-testid="input-password"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 text-[#5d6b72] hover:text-[#1f3038]"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    data-testid="button-toggle-password"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>

              {error && (
                <div
                  id="login-error"
                  role="alert"
                  aria-live="assertive"
                  className="text-sm text-destructive"
                  data-testid="text-login-error"
                >
                  {error}
                </div>
              )}

              <Button
                type="submit"
                className="w-full bg-[#0d7480] hover:bg-[#0a5d67] text-white rounded-full h-11 font-medium"
                disabled={isLoading}
                data-testid="button-sign-in"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>
            </form>

            <div className="mt-5 text-center">
              <Link
                href="/pre-login-accessibility"
                className="text-sm text-[#5d6b72] underline underline-offset-4 hover:text-[#1f3038]"
                data-testid="link-pre-login-accessibility"
              >
                Adjust accessibility before signing in
              </Link>
            </div>

            <div className="mt-6 rounded-xl bg-[#ecf0f2] p-4 border border-[#1f3038]/10">
              <p className="text-xs font-medium text-[#1f3038] text-center mb-1">
                Instant demo credentials
              </p>
              <p className="text-xs text-[#5d6b72] text-center mb-3">
                Select a role to fill email and password automatically.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {DEMO_ACCOUNTS.map(({ role, email: demoEmail, icon: Icon }) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => {
                      setEmail(demoEmail);
                      setPassword("password123");
                      setError("");
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-[#1f3038]/15 bg-white px-2.5 py-2 text-xs font-medium text-[#1f3038] transition-colors hover:border-[#0d7480] hover:text-[#0d7480]"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {role}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
