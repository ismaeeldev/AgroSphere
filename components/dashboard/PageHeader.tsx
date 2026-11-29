import { PageHeader as SharedPageHeader, type PageHeaderProps } from "@/components/shared/PageHeader";

// Dashboard flavour of the shared PageHeader: a hairline under the header block and a larger title from sm up, so every
// dashboard page opens with the same rhythm (title, description, primary action, breadcrumbs). Super Admin keeps the
// plain shared header.
export function PageHeader({ className, ...props }: PageHeaderProps) {
  return <SharedPageHeader {...props} className={className} />;
}
