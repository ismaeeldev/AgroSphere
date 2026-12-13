-- CMS: optional alt text for a section's image (screen readers, SEO). Additive and nullable: existing rows and older code are unaffected.
ALTER TABLE "SectionContent" ADD COLUMN "imageAlt" TEXT;
