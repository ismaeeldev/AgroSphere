import { notFoundMetadata } from "@/lib/storefront/not-found-metadata";
import StorefrontNotFound from "../../not-found";

// SF-C: this boundary's metadata replaces the case-studies LIST page SEO that the segment layout would otherwise lend a 404.
export const metadata = notFoundMetadata("Case study");
export default StorefrontNotFound;
