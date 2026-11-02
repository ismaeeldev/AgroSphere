"use client";

import { motion, useReducedMotion, type Variants } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/shared/Container";
import { ArrowRight, BadgeCheck, Leaf, ShieldCheck, Sprout, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";

const STAT_ICONS = [BadgeCheck, Users];

// Module 7.2 — copy and the hero image come from the tenant's `home/hero` row.
// CTAs go to the catalog and, when the tenant has categories, the categories anchor.
export function Hero({
  content,
  showCategoriesCta,
}: {
  content: ResolvedSection<"hero">;
  showCategoriesCta: boolean;
}) {
  const reduce = useReducedMotion();
  const { headline, subheadline, imageUrl, body } = content;

  const containerVariants: Variants = {
    hidden: {},
    visible: { transition: { staggerChildren: reduce ? 0 : 0.08 } },
  };

  const itemVariants: Variants = {
    hidden: reduce ? { opacity: 1, y: 0 } : { opacity: 0, y: 16 },
    visible: { opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.55, ease: [0.16, 1, 0.3, 1] } },
  };

  return (
    <section className="relative overflow-hidden bg-background pt-24 pb-16 lg:pt-28 lg:pb-20">
      <div className="pointer-events-none absolute inset-0 bg-agriculture-pattern" />
      <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-secondary/10 blur-3xl" />

      <Container className="relative z-10">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <motion.div
            variants={containerVariants}
            initial="hidden"
            animate="visible"
            className="flex flex-col items-start text-left"
          >
            {body.eyebrow && (
              <motion.div variants={itemVariants} className="mb-5 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-primary">
                <Sprout size={16} aria-hidden="true" />
                <span>{body.eyebrow}</span>
              </motion.div>
            )}

            <motion.h1
              variants={itemVariants}
              className="mb-5 max-w-xl text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground md:text-5xl"
            >
              <Highlighted text={headline} highlight={body.highlight} />
            </motion.h1>

            {subheadline && (
              <motion.p variants={itemVariants} className="mb-8 max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">
                {subheadline}
              </motion.p>
            )}

            <motion.div variants={itemVariants} className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Button
                size="lg"
                render={<Link href="/products" />}
                nativeButton={false}
                className="h-12 rounded-full bg-primary px-7 text-base font-semibold text-primary-foreground shadow-sm transition-transform hover:bg-primary/90 active:scale-[0.98]"
              >
                <span className="flex items-center">
                  {body.primaryCtaLabel}
                  <ArrowRight className="ml-2 h-5 w-5" aria-hidden="true" />
                </span>
              </Button>

              {showCategoriesCta && (
                <Button
                  size="lg"
                  variant="outline"
                  render={<Link href="#categories" />}
                  nativeButton={false}
                  className="h-12 rounded-full border-border bg-card px-7 text-base font-semibold text-foreground transition-transform hover:bg-muted active:scale-[0.98]"
                >
                  <span className="flex items-center">
                    {body.secondaryCtaLabel}
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                  </span>
                </Button>
              )}
            </motion.div>
          </motion.div>

          <motion.div
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduce ? 0 : 0.6, delay: reduce ? 0 : 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="relative mx-auto w-full max-w-xl lg:max-w-none"
          >
            <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-gradient-to-tr from-primary to-secondary shadow-lg shadow-primary/10">
              <div className="absolute inset-0 flex items-center justify-center">
                <Leaf className="h-24 w-24 text-white/70" aria-hidden="true" />
              </div>
              {imageUrl && (
                <Image
                  src={imageUrl}
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  className="object-cover"
                  priority
                  unoptimized={!imageUrl.startsWith("/")}
                />
              )}
            </div>

            {body.badgeTitle && (
              <div className="absolute bottom-4 left-4 flex max-w-[min(100%-2rem,16rem)] items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-md">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary/15 text-primary">
                  <ShieldCheck size={20} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{body.badgeTitle}</p>
                  <p className="truncate text-xs text-muted-foreground">{body.badgeSubtitle}</p>
                </div>
              </div>
            )}

            {body.stats.length > 0 && (
              <div className="absolute right-4 top-4 hidden min-w-[9.5rem] flex-col gap-2.5 rounded-xl border border-border bg-card/95 p-3 shadow-md backdrop-blur-sm sm:flex">
                {body.stats.map((stat, i) => {
                  const Icon = STAT_ICONS[i % STAT_ICONS.length];
                  return (
                    <div key={i} className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold leading-none text-foreground">{stat.value}</p>
                        <p className="mt-1 truncate text-xs text-muted-foreground">{stat.label}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        </div>

        {body.stats.length > 0 && (
          <dl className="mt-6 grid grid-cols-2 gap-3 sm:hidden">
            {body.stats.map((stat) => (
              <div key={stat.label} className="rounded-xl border border-border bg-card px-3 py-2.5">
                <dd className="text-sm font-semibold text-foreground">{stat.value}</dd>
                <dt className="mt-1 text-xs text-muted-foreground">{stat.label}</dt>
              </div>
            ))}
          </dl>
        )}
      </Container>
    </section>
  );
}
