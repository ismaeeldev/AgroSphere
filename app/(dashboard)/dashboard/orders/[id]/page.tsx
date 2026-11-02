import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { ORDER_ROLES } from "@/lib/orders/route-guard";
import { OrderDetailClient } from "@/components/dashboard/orders/OrderDetailClient";

interface OrderDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function OrderDetailPage({ params }: OrderDetailPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ORDER_ROLES);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  const { id } = await params;
  return <OrderDetailClient orderId={id} />;
}
