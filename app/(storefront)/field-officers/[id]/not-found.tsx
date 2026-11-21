import { notFoundMetadata } from "@/lib/storefront/not-found-metadata";
import StorefrontNotFound from "../../not-found";

// SF-C: replaces the Nearby Help SEO the segment layout would otherwise lend a missing officer profile.
export const metadata = notFoundMetadata("Field officer");
export default StorefrontNotFound;
