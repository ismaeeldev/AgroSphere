import Image from "next/image";
import { BarChart3, Leaf, ShieldCheck, Sprout, Store } from "lucide-react";
import { FieldArt } from "./FieldArt";

export type PanelVariant = "signin" | "invite" | "account" | "customer" | "customer-signup";

const COPY: Record<PanelVariant, { eyebrow: string; headline: React.ReactNode; lead: string }> = {
  signin: {
    eyebrow: "Staff workspace",
    headline: (
      <>
        Your whole store, in one <em>calm</em> workspace.
      </>
    ),
    lead: "Orders, stock, customers and crop-care tools, built for the people who keep the shelves full.",
  },
  invite: {
    eyebrow: "Team invitation",
    headline: (
      <>
        Welcome to the <em>team</em>.
      </>
    ),
    lead: "Invitations are single-use. Choose a password once and you are straight into the dashboard with the access your role needs.",
  },
  account: {
    eyebrow: "Account security",
    headline: (
      <>
        Back in, <em>safely</em>.
      </>
    ),
    lead: "Reset links are single-use and short-lived, so a forwarded email cannot be used later.",
  },
  customer: {
    eyebrow: "Customer account",
    headline: (
      <>
        Welcome <em>back</em>.
      </>
    ),
    lead: "Pick up where you left off: your cart, your orders and your saved crop-care advice are waiting.",
  },
  "customer-signup": {
    eyebrow: "Create your account",
    headline: (
      <>
        Grow with <em>confidence</em>.
      </>
    ),
    lead: "Order crop protection products, track deliveries and keep your fields and advice in one place.",
  },
};

const POINTS = {
  signin: [
    { icon: Store, title: "Orders and stock, live", sub: "Fulfil, refund and restock without leaving the page." },
    { icon: Sprout, title: "Crop-care tools for your customers", sub: "AI diagnosis and dosage guidance under your brand." },
    { icon: BarChart3, title: "Numbers you can act on", sub: "Revenue, best sellers and low-stock alerts at a glance." },
  ],
  invite: [
    { icon: ShieldCheck, title: "Role-based access", sub: "You only see what your role needs." },
    { icon: Store, title: "Everything in one place", sub: "Catalogue, orders and customers, shared with your team." },
    { icon: Sprout, title: "Ready in under a minute", sub: "Choose a password and sign in." },
  ],
  account: [
    { icon: ShieldCheck, title: "Single-use link", sub: "It stops working the moment you use it." },
    { icon: Leaf, title: "Expires in one hour", sub: "Request a fresh one any time." },
    { icon: Store, title: "Other sessions signed out", sub: "A reset ends every older sign-in." },
  ],
  customer: [
    { icon: Store, title: "Your cart is saved", sub: "Sign in on any phone and carry on." },
    { icon: Sprout, title: "Track every order", sub: "From payment to your farm gate." },
    { icon: ShieldCheck, title: "Secure payments", sub: "Cards are handled by Stripe, never stored here." },
  ],
  "customer-signup": [
    { icon: Sprout, title: "Expert crop-care help", sub: "Dosage guidance and diagnosis from your store." },
    { icon: Store, title: "Reorder in a tap", sub: "Your past orders are one button away." },
    { icon: ShieldCheck, title: "Free and private", sub: "We never sell your details." },
  ],
} as const;

const d = (n: number) => ({ "--d": n }) as React.CSSProperties;

/** The brand side of the split screen. All colour comes from the tenant tokens, so a very light or very dark primary stays readable. */
export function BrandPanel({ variant = "signin" }: { variant?: PanelVariant }) {
  const c = COPY[variant];
  return (
    <>
      <div className="auth-panel__photo" aria-hidden="true">
        <Image src="/images/auth/field.webp" alt="" fill sizes="(min-width: 1024px) 52vw, 1px" quality={70} />
      </div>
      <div className="auth-panel__wash" aria-hidden="true" />
      <div className="auth-panel__orb" aria-hidden="true" style={{ width: "22rem", height: "22rem", right: "-6rem", top: "-5rem" }} />
      <FieldArt />
      <div className="auth-grain" aria-hidden="true" />
      <div className="auth-panel__content">
        <p className="auth-panel__eyebrow au-rise" style={d(1)}>
          <Leaf className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          {c.eyebrow}
        </p>
        <div className="flex flex-col gap-5">
          <h2 className="auth-panel__headline au-rise" style={d(2)}>
            {c.headline}
          </h2>
          <p className="auth-panel__lead au-rise" style={d(3)}>
            {c.lead}
          </p>
        </div>
        <ul className="auth-points" aria-label="What you get">
          {POINTS[variant].map((p, i) => (
            <li key={p.title} className="auth-point au-rise" style={d(4 + i)}>
              <span className="auth-point__icon">
                <p.icon className="size-[1.1rem]" strokeWidth={1.5} aria-hidden="true" />
              </span>
              <span>
                <strong>{p.title}</strong>
                <span className="au-sub">{p.sub}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="auth-panel__foot">
          <ShieldCheck className="size-4" strokeWidth={1.5} aria-hidden="true" />
          Encrypted sign-in. Powered by AgroSphere.
        </p>
      </div>
    </>
  );
}
