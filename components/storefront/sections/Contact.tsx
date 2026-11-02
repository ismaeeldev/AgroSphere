"use client";

import { motion } from "framer-motion";
import { Container } from "@/components/shared/Container";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { createElement } from "react";
import { Info } from "lucide-react";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";
import { getSectionIcon } from "./section-icons";

// Module 7.2 — header copy, the form title and the contact-detail cards come from the tenant's
// `home/contact` SectionContent row. The <form> is the original's, untouched: it has NO
// submission logic (onSubmit only calls preventDefault and the inputs aren't even named), so
// there was no working submission to preserve — real handling belongs to a later module.
export function Contact({ content }: { content: ResolvedSection<"contact"> }) {
  const { ref, controls, variants } = useScrollReveal();
  const { headline, subheadline, body } = content;

  return (
    <section id="contact" className="section-padding relative scroll-mt-24 bg-muted">
      <Container>
        <motion.div
          ref={ref}
          initial="hidden"
          animate={controls}
          variants={variants}
          className="text-center max-w-3xl mx-auto mb-16"
        >
          {body.eyebrow && (
            <span className="text-primary font-bold uppercase tracking-wider text-sm mb-2 block">{body.eyebrow}</span>
          )}
          <h2 className="mb-4 text-3xl font-extrabold text-foreground md:text-4xl">
            <Highlighted text={headline} highlight={body.highlight} />
          </h2>
          {subheadline && <p className="text-lg text-foreground/70">{subheadline}</p>}
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
          {/* Contact Details */}
          <motion.div
            initial="hidden"
            animate={controls}
            variants={{
              hidden: { opacity: 0, x: -50 },
              visible: { opacity: 1, x: 0, transition: { duration: 0.6 } },
            } as any}
            className="space-y-8"
          >
            {body.details.map((info, i) => (
              <div key={i} className="flex flex-row items-start gap-4 p-6 bg-card rounded-2xl shadow-sm border border-border/50 hover:shadow-md transition-shadow">
                <div className="w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center shrink-0">
                  {createElement(getSectionIcon(info.icon, Info), { className: "text-primary", "aria-hidden": true })}
                </div>
                <div>
                  <h4 className="font-bold text-lg text-foreground mb-1">{info.title}</h4>
                  <p className="text-foreground/70 text-base">{info.value}</p>
                </div>
              </div>
            ))}
          </motion.div>

          {/* Contact Form */}
          <motion.div
            initial="hidden"
            animate={controls}
            variants={{
              hidden: { opacity: 0, x: 50 },
              visible: { opacity: 1, x: 0, transition: { duration: 0.6 } },
            } as any}
            className="bg-card p-8 md:p-10 rounded-3xl shadow-xl shadow-black/5 border border-border/50"
          >
            <h3 className="text-2xl font-bold text-foreground mb-6">{body.formTitle}</h3>
            <form className="space-y-6" onSubmit={(e) => e.preventDefault()}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label htmlFor="contact-first-name" className="text-sm font-semibold text-foreground">First Name</label>
                  <Input id="contact-first-name" placeholder="John" className="h-12 bg-muted border-border/50 rounded-xl" />
                </div>
                <div className="space-y-2">
                  <label htmlFor="contact-last-name" className="text-sm font-semibold text-foreground">Last Name</label>
                  <Input id="contact-last-name" placeholder="Doe" className="h-12 bg-muted border-border/50 rounded-xl" />
                </div>
              </div>
              <div className="space-y-2">
                <label htmlFor="contact-email" className="text-sm font-semibold text-foreground">Email</label>
                <Input id="contact-email" type="email" placeholder="john@example.com" className="h-12 bg-muted border-border/50 rounded-xl" />
              </div>
              <div className="space-y-2">
                <label htmlFor="contact-message" className="text-sm font-semibold text-foreground">How can we help?</label>
                <Textarea id="contact-message" placeholder="Describe your crop or pest problem..." rows={5} className="bg-muted border-border/50 rounded-xl resize-none" />
              </div>
              <Button type="submit" className="w-full h-14 text-base font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/20 rounded-xl">
                Submit Request
              </Button>
            </form>
          </motion.div>
        </div>
      </Container>
    </section>
  );
}
