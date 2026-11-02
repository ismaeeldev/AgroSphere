"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { AuthVisual } from "@/components/storefront/auth/AuthVisual";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Mail, Lock, ArrowRight, Leaf } from "lucide-react";

import { toast } from "sonner";
import { TOAST_DURATION } from "@/lib/toasts";
import { parseApiError } from "@/lib/api-error";
import { isValidRedirectTarget } from "@/lib/redirect-validation";
import { CART_MERGED_FLAG } from "@/components/storefront/auth/CartMergedNotice";

// Module 7.5 (SRS 4.1) — login wiring. NOT NextAuth signIn("credentials"): this project registers
// no Credentials provider (incompatible with database sessions — see lib/auth/tenant-auth.ts and
// docs/PROJECT-STATE.md's Module 7.5 decision). The sequence below is the whole point of SRS 4.1's
// "merge before any post-login redirect completes", so every step is AWAITED, in order:
//   1. POST /api/customer/login         → real database Session + cookie (tenant from subdomain)
//   2. POST /api/customer/cart/merge    → awaits Module 7.4's mergeCartOnLogin server-side
//   3. window.location.href = target    → only now. A HARD navigation, never router.push(): the
//      router-cache auth-bypass bug class (app/(dashboard)/dashboard/login/page.tsx) applies here too.
// Visual design is unchanged from the pre-7.5 page; only this handler changed.

function postLoginTarget(): string {
  const requested = new URLSearchParams(window.location.search).get("returnTo");
  return isValidRedirectTarget(requested) ? requested : "/";
}

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);

    const formData = new FormData(e.currentTarget);
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    try {
      const response = await fetch("/api/customer/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw parseApiError(body);
      }

      // Step 2 — awaited. A merge failure must not strand a correctly signed-in farmer on the login
      // page: the merge is one transaction, so on failure the guest cart is untouched (not lost).
      try {
        const mergeRes = await fetch("/api/customer/cart/merge", { method: "POST" });
        const merge = mergeRes.ok ? await mergeRes.json().catch(() => null) : null;
        if (merge?.merged) sessionStorage.setItem(CART_MERGED_FLAG, "1");
      } catch {
        /* see above */
      }

      // Step 3 — only after the merge response has arrived.
      window.location.href = postLoginTarget();
    } catch (error) {
      const apiError = parseApiError(error);
      toast.error(apiError.message, { duration: TOAST_DURATION.error });
      setLoading(false);
    }
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
  } as const;
  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: "easeOut" as const } },
  } as const;

  return (
    <div className="flex min-h-[100dvh]">

      {/* ── LEFT: Visual Panel ── */}
      <div className="sticky top-0 hidden h-[100dvh] lg:block lg:w-[45%] xl:w-1/2">
        <AuthVisual
          heading="Welcome back"
          subheading="Protect your crops with intelligence. Log in to access smart agronomy tools and personalised crop insights."
        />
      </div>

      {/* ── RIGHT: Form Panel ── */}
      <div className="flex min-h-[100dvh] flex-1 items-center justify-center overflow-y-auto bg-gradient-to-br from-secondary/10 via-secondary/10 to-secondary/15 px-6 py-12">

        {/* Soft background orb */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-secondary/6 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-72 h-72 bg-secondary/5 rounded-full blur-3xl pointer-events-none" />

        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="relative w-full max-w-md z-10"
        >
          {/* Mobile logo (visible only when visual is hidden) */}
          <motion.div variants={itemVariants} className="flex items-center gap-2 mb-8 lg:hidden">
            <Leaf className="w-7 h-7 text-secondary" />
            <span className="text-2xl font-extrabold text-primary">
              Agro<span className="text-secondary">Sphere</span>
            </span>
          </motion.div>

          {/* Card */}
          <motion.div
            variants={itemVariants}
            className="bg-white/70 backdrop-blur-xl border border-white/60 rounded-3xl shadow-2xl shadow-primary/10 p-8 md:p-10"
          >
            {/* Header */}
            <motion.div variants={itemVariants} className="mb-8">
              <h1 className="mb-2 text-2xl font-extrabold text-primary md:text-3xl">
                Sign In
              </h1>
              <p className="text-sm text-muted-foreground">
                Don&apos;t have an account?{" "}
                <Link href="/signup" className="text-secondary font-semibold hover:underline">
                  Create one free
                </Link>
              </p>
            </motion.div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Email */}
              <motion.div variants={itemVariants} className="space-y-1.5">
                <Label htmlFor="email" className="text-sm font-semibold text-muted-foreground">Email Address</Label>
                <div
                  className={`relative rounded-xl transition-all duration-300 ${
                    focused === "email" ? "ring-2 ring-secondary/40" : ""
                  }`}
                >
                  <Mail className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors duration-200 ${focused ==="email"?"text-secondary":"text-muted-foreground"}`} />
                  <Input
                    name="email"
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    required
                    onFocus={() => setFocused("email")}
                    onBlur={() => setFocused(null)}
                    className="pl-10 h-12 rounded-xl border-border bg-white/80 focus-visible:ring-0 focus-visible:border-secondary transition-all duration-300 text-foreground placeholder:text-muted-foreground"
                  />
                </div>
              </motion.div>

              {/* Password */}
              <motion.div variants={itemVariants} className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <Label htmlFor="password" className="text-sm font-semibold text-muted-foreground">Password</Label>
                  <Link href="#" className="text-xs text-secondary font-medium hover:underline">Forgot password?</Link>
                </div>
                <div
                  className={`relative rounded-xl transition-all duration-300 ${
                    focused === "password" ? "ring-2 ring-secondary/40" : ""
                  }`}
                >
                  <Lock className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors duration-200 ${focused ==="password"?"text-secondary":"text-muted-foreground"}`} />
                  <Input
                    name="password"
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    required
                    onFocus={() => setFocused("password")}
                    onBlur={() => setFocused(null)}
                    className="pl-10 pr-10 h-12 rounded-xl border-border bg-white/80 focus-visible:ring-0 focus-visible:border-secondary transition-all duration-300 text-foreground placeholder:text-muted-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-0.5 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-secondary transition-colors focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </motion.div>

              {/* Submit */}
              <motion.div variants={itemVariants} className="pt-2">
                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl font-bold text-white text-base relative overflow-hidden group
                    bg-gradient-to-r from-primary-mid to-secondary
                    shadow-[0_4px_20px_rgba(76,175,80,0.4)]
                    hover:shadow-[0_6px_28px_rgba(76,175,80,0.6)]
                    hover:scale-[1.02] transition-all duration-300 disabled:opacity-70"
                >
                  <span className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                  {loading ? (
                    <span className="flex items-center gap-2 justify-center">
                      <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                      Signing in...
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 justify-center">
                      Sign In
                      <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
                    </span>
                  )}
                </Button>
              </motion.div>
            </form>

            {/* Divider */}
            <motion.div variants={itemVariants} className="flex items-center gap-3 my-6">
              <div className="flex-1 h-px bg-muted" />
              <span className="text-xs text-muted-foreground font-medium">or continue with</span>
              <div className="flex-1 h-px bg-muted" />
            </motion.div>

            {/* OAuth placeholder */}
            <motion.div variants={itemVariants} className="grid grid-cols-2 gap-3">
              {["Google", "GitHub"].map((provider) => (
                <button
                  key={provider}
                  type="button"
                  className="h-11 rounded-xl border border-border bg-white/80 hover:bg-card hover:border-secondary/40 transition-all duration-200 text-sm font-semibold text-foreground hover:scale-[1.02]"
                >
                  {provider}
                </button>
              ))}
            </motion.div>
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
