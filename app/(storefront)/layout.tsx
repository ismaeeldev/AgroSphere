import { ClientLayoutWrapper } from "@/components/storefront/layout/ClientLayoutWrapper";
import { CartProvider } from "@/context/CartContext";
import { AuthProvider } from "@/context/AuthContext";
import { ChatbotFAB } from "@/components/ui/ChatbotFAB";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";

export default function StorefrontLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthProvider>
      <CartProvider>
        <ClientLayoutWrapper>
          <ErrorBoundary>{children}</ErrorBoundary>
        </ClientLayoutWrapper>
        <ChatbotFAB />
      </CartProvider>
    </AuthProvider>
  );
}
