export default function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      {/* Module 1.6 wraps {children} here with an interface-scoped error boundary — do not nest a second one inside individual pages */}
      {children}
    </>
  );
}
