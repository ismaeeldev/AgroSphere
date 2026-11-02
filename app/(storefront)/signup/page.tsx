"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { AuthVisual } from "@/components/storefront/auth/AuthVisual";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Mail, Lock, User, ArrowRight, Leaf, CheckCircle } from "lucide-react";

import { toast } from "sonner";
import { TOAST_DURATION } from "@/lib/toasts";
import { parseApiError } from "@/lib/api-error";
import { isValidRedirectTarget } from "@/lib/redirect-validation";
import { CART_MERGED_FLAG } from "@/components/storefront/auth/CartMergedNotice";

// Module 7.5 (SRS 4.1) — signup wiring (visual design unchanged; only this handler + the success
// state's copy changed). POST /api/customer/signup creates the customer on THIS subdomain's tenant,
// signs them in, and AWAITS the guest-cart merge server-side before it responds — so by the time
// the confirmation state renders, the merged cart already exists. "Continue shopping" is a hard
// navigation (never router.push — router-cache auth-bypass bug class).

const MIN_PASSWORD = 8;

export default function SignupPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const done = sentTo !== null;

  const continueShopping = () => {
    const requested = new URLSearchParams(window.location.search).get("returnTo");
    window.location.href = isValidRedirectTarget(requested) ? requested : "/";
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);

    const formData = new FormData(e.currentTarget);
    const name = formData.get("name") as string;
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    if (password.length < MIN_PASSWORD) {
      toast.error(`Password must be at least ${MIN_PASSWORD} characters long`, {
        duration: TOAST_DURATION.error,
      });
      setLoading(false);
      return;
    }

    try {
      const response = await fetch("/api/customer/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw parseApiError(body);
      }
      if (body?.cartMerged) {
        try {
          sessionStorage.setItem(CART_MERGED_FLAG, "1");
        } catch {
          /* private mode — the notice is a nicety */
        }
      }
      setSentTo(typeof body?.email === "string" ? body.email : email);
    } catch (error) {
      const apiError = parseApiError(error);
      toast.error(apiError.message, { duration: TOAST_DURATION.error });
    } finally {
      setLoading(false);
    }
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.09 } },
  } as const;
  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: "easeOut" as const } },
  } as const;

  const inputClass = (field: string) =>
    `h-12 rounded-xl border-border bg-white/80 focus-visible:ring-0 focus-visible:border-secondary transition-all duration-300 text-foreground placeholder:text-muted-foreground ${field ==="password"|| field ==="confirmPassword"?"pr-10":""}`;

  const wrapperClass = (field: string) =>
    `relative rounded-xl transition-all duration-300 ${focused === field ? "ring-2 ring-secondary/40" : ""}`;

  return (
    <div className="flex min-h-[100dvh]">

      {/* ── LEFT: Visual Panel ── */}
      <div className="sticky top-0 hidden h-[100dvh] lg:block lg:w-[45%] xl:w-1/2">
        <AuthVisual
          heading="Protect your crops with intelligence"
          subheading="Join 50,000+ farmers who trust AgroSphere for smarter crop protection, precision agriculture, and higher yields."
        />
      </div>

      {/* ── RIGHT: Form Panel ── */}
      <div className="flex min-h-[100dvh] flex-1 items-center justify-center overflow-y-auto bg-gradient-to-br from-secondary/10 via-secondary/10 to-secondary/15 px-6 py-12">

        <div className="absolute top-0 right-0 w-96 h-96 bg-secondary/6 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-72 h-72 bg-secondary/5 rounded-full blur-3xl pointer-events-none" />

        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="relative w-full max-w-md z-10"
        >
          {/* Mobile logo */}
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
            {done ? (
              /* ✅ Success state */
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex flex-col items-center text-center py-6 gap-4"
              >
                <div className="w-16 h-16 rounded-full bg-secondary/10 flex items-center justify-center">
                  <CheckCircle className="w-9 h-9 text-secondary" />
                </div>
                <h2 className="text-2xl font-extrabold text-primary">Check your inbox</h2>
                <p className="text-muted-foreground text-sm" role="status">
                  We&apos;ve sent a verification link to <span className="font-semibold text-foreground break-all">{sentTo}</span>. Check your inbox to verify your account.
                </p>
                <Button
                  type="button"
                  onClick={continueShopping}
                  className="mt-2 h-11 px-8 rounded-xl bg-gradient-to-r from-primary-mid to-secondary text-white font-bold hover:scale-[1.02] transition-transform"
                >
                  Continue shopping
                </Button>
              </motion.div>
            ) : (
              <>
                {/* Header */}
                <motion.div variants={itemVariants} className="mb-7">
                  <h1 className="mb-2 text-2xl font-extrabold text-primary md:text-3xl">
                    Create Account
                  </h1>
                  <p className="text-sm text-muted-foreground">
                    Already have an account?{" "}
                    <Link href="/login" className="text-secondary font-semibold hover:underline">
                      Sign in here
                    </Link>
                  </p>
                </motion.div>

                {/* Form */}
                <form onSubmit={handleSubmit} className="space-y-4">

                  {/* Full Name */}
                  <motion.div variants={itemVariants} className="space-y-1.5">
                    <Label htmlFor="name" className="text-sm font-semibold text-muted-foreground">Full Name</Label>
                    <div className={wrapperClass("name")}>
                      <User className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors ${focused ==="name"?"text-secondary":"text-muted-foreground"}`} />
                      <Input name="name" id="name" type="text" placeholder="Ahmed Khan" required
                        className={`pl-10 ${inputClass("name")}`}
                        onFocus={() => setFocused("name")} onBlur={() => setFocused(null)} />
                    </div>
                  </motion.div>

                  {/* Email */}
                  <motion.div variants={itemVariants} className="space-y-1.5">
                    <Label htmlFor="email" className="text-sm font-semibold text-muted-foreground">Email Address</Label>
                    <div className={wrapperClass("email")}>
                      <Mail className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors ${focused ==="email"?"text-secondary":"text-muted-foreground"}`} />
                      <Input name="email" id="email" type="email" placeholder="you@example.com" required
                        className={`pl-10 ${inputClass("email")}`}
                        onFocus={() => setFocused("email")} onBlur={() => setFocused(null)} />
                    </div>
                  </motion.div>

                  {/* Password */}
                  <motion.div variants={itemVariants} className="space-y-1.5">
                    <Label htmlFor="password" className="text-sm font-semibold text-muted-foreground">Password</Label>
                    <div className={wrapperClass("password")}>
                      <Lock className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors ${focused ==="password"?"text-secondary":"text-muted-foreground"}`} />
                      <Input name="password" id="password" type={showPassword ? "text" : "password"} placeholder="Min. 8 characters" required minLength={8}
                        className={`pl-10 ${inputClass("password")}`}
                        onFocus={() => setFocused("password")} onBlur={() => setFocused(null)} />
                      <button type="button" onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-0.5 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-secondary transition-colors focus-visible:ring-2 focus-visible:ring-ring">
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </motion.div>

                  {/* Terms */}
                  <motion.div variants={itemVariants} className="flex items-start gap-2 pt-1">
                    <input type="checkbox" id="terms" required className="mt-0.5 accent-secondary w-4 h-4 cursor-pointer" />
                    <label htmlFor="terms" className="text-xs text-muted-foreground leading-relaxed">
                      I agree to the{" "}
                      <Link href="#" className="text-secondary hover:underline font-medium">Terms of Service</Link>{" "}
                      and{" "}
                      <Link href="#" className="text-secondary hover:underline font-medium">Privacy Policy</Link>
                    </label>
                  </motion.div>

                  {/* Submit */}
                  <motion.div variants={itemVariants} className="pt-1">
                    <Button
                      type="submit"
                      disabled={loading}
                      className="w-full h-12 rounded-xl font-bold text-white text-base relative overflow-hidden group
                        bg-gradient-to-r from-primary-mid to-secondary
                        shadow-[0_4px_20px_rgba(76,175,80,0.4)]
                        hover:shadow-[0_6px_28px_rgba(76,175,80,0.6)]
                        hover:scale-[1.02] transition-all duration-300 disabled:opacity-70"
                    >
                      <span className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                      {loading ? (
                        <span className="flex items-center gap-2 justify-center">
                          <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                          Creating account...
                        </span>
                      ) : (
                        <span className="flex items-center gap-2 justify-center">
                          Create Account
                          <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform duration-300" />
                        </span>
                      )}
                    </Button>
                  </motion.div>
                </form>

              </>
            )}
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
