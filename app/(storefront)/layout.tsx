import { ClientLayoutWrapper } from "@/components/storefront/layout/ClientLayoutWrapper";
import { CartProvider } from "@/context/CartContext";
import { AuthProvider } from "@/context/AuthContext";
import { ChatbotFAB } from "@/components/ui/ChatbotFAB";

export default function StorefrontLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthProvider>
      <CartProvider>
        <ClientLayoutWrapper>
          {/* Module 1.6 wraps {children} here with an interface-scoped error boundary — do not nest a second one inside individual pages */}
          {children}
        </ClientLayoutWrapper>
        <ChatbotFAB />
      </CartProvider>
    </AuthProvider>
  );
}
