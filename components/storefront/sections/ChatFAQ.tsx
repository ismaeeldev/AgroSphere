"use client";

import { useState, useRef, useEffect } from "react";
import { Container } from "@/components/shared/Container";
import { Reveal } from "@/components/shared/Reveal";
import { Bot, Sparkles, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableText, EditableItem } from "@/components/storefront/edit/Editable";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";

type Message = {
  id: string;
  sender: "bot" | "user";
  text: string;
};

// Module 7.2 — header copy, assistant name, welcome message and the question/answer pairs come
// from the tenant's `home/chat-faq` SectionContent row (the page omits the section if the tenant
// saved an empty FAQ list). The simulated chat interaction is the original's, unchanged.
export function ChatFAQ({ content, edit }: { content: ResolvedSection<"chat-faq">; edit?: SectionEdit }) {
  const { headline, subheadline, body } = content;
  const FAQ_DATA = body.items.map((item, i) => ({ id: `q${i + 1}`, ...item }));

  const [messages, setMessages] = useState<Message[]>([
    { id: "welcome", sender: "bot", text: body.welcomeMessage }
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom of chat
  useEffect(() => {
    if (scrollRef.current) {
      const scrollElement = scrollRef.current;
      scrollElement.scrollTo({
        top: scrollElement.scrollHeight,
        behavior: "smooth"
      });
    }
  }, [messages, isTyping]);

  const handleAsk = (faqId: string) => {
    if (isTyping) return;
    
    // Check if the question was already asked
    if (messages.some(m => m.id === `u-${faqId}`)) return;

    const faq = FAQ_DATA.find(f => f.id === faqId);
    if (!faq) return;

    // Add user message
    setMessages(prev => [...prev, { id: `u-${faqId}`, sender: "user", text: faq.question }]);
    setIsTyping(true);

    // Simulate AI thinking and typing duration
    setTimeout(() => {
      setIsTyping(false);
      setMessages(prev => [...prev, { id: `b-${faqId}`, sender: "bot", text: faq.answer }]);
    }, 450);
  }

  return (
    <section className="section-padding relative overflow-hidden bg-gradient-to-br from-primary-glass via-primary to-primary-glass">
      <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute -left-20 top-10 h-96 w-96 rounded-full bg-secondary/25 blur-3xl" />
      <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-accent/20 blur-3xl [animation-delay:-7s]" />
      <div aria-hidden="true" className="bg-agriculture-pattern pointer-events-none absolute inset-0 opacity-[0.07]" />
      <Container className="relative z-10">
        
        <Reveal className="mx-auto mb-14 max-w-2xl text-center">
          {body.eyebrow && (
            <Badge {...attrsFor(edit, "eyebrow")} className="mb-4 border border-white/25 bg-white/10 px-4 py-1.5 text-sm font-semibold uppercase tracking-wide text-white backdrop-blur hover:bg-white/15">
              {body.eyebrow}
            </Badge>
          )}
          <EditableText as="h2" edit={edit} field="headline" className="mb-4 text-3xl font-extrabold tracking-tight text-white md:text-4xl lg:text-[2.6rem]">
            <Highlighted text={headline} highlight={body.highlight} className="text-secondary" attrs={attrsFor(edit, "highlight")} />
          </EditableText>
          {subheadline && <EditableText as="p" edit={edit} field="subheadline" className="text-base leading-relaxed text-white/75 md:text-lg">{subheadline}</EditableText>}
        </Reveal>

        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          
          {/* FAQ Suggestions Panel (Left / Top) */}
          <div className="lg:col-span-4 flex flex-col gap-3">
            <h3 className="mb-2 flex items-center gap-2 pl-2 text-sm font-bold uppercase tracking-widest text-white/70">
              <Sparkles size={14} className="animate-sparkle text-secondary" /> Suggested Prompts
            </h3>
            
            {FAQ_DATA.map((faq, qi) => {
              const isAsked = messages.some(m => m.id === `u-${faq.id}`);
              return (
                 <EditableItem
                  as="button"
                  edit={edit}
                  field={`item:items:${qi}`}
                  key={faq.id}
                  onClick={() => handleAsk(faq.id)}
                  disabled={isTyping || isAsked}
                  className={`group flex items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-all duration-300 ${
                    isAsked
                      ? "cursor-not-allowed border-white/10 bg-white/5 opacity-50"
                      : "cursor-pointer border-white/15 bg-white/10 backdrop-blur hover:-translate-y-1 hover:border-white/35 hover:bg-white/20"
                  }`}
                 >
                   <EditableText edit={edit} field={`list:items:${qi}:question`} className={`text-sm font-bold transition-colors ${isAsked ? "text-white/50" : "text-white"}`}>
                     &ldquo;{faq.question}&rdquo;
                   </EditableText>
                   {!isAsked && <Send className="h-4 w-4 shrink-0 text-secondary transition-transform duration-300 group-hover:translate-x-1" />}
                 </EditableItem>
              )
            })}
          </div>

          {/* Chat Interface Mockup (Right / Bottom) */}
          <Reveal delay={0.12} className="relative flex min-h-[26rem] flex-col overflow-hidden rounded-[1.75rem] bg-muted shadow-[0_40px_90px_-30px_rgba(0,0,0,0.6)] lg:col-span-8">
            
            {/* Premium Chat Header */}
            <div className="bg-gradient-to-br from-primary via-primary to-emerald-900/90 p-5 flex items-center gap-4 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.5)] z-10">
               <div className="w-12 h-12 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20 shadow-inner">
                 <Bot className="text-primary-foreground w-6 h-6" />
               </div>
               <div>
                  <EditableText as="h3" edit={edit} field="assistantName" className="text-primary-foreground font-extrabold text-lg">{body.assistantName}</EditableText>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-primary-foreground/80">
                    <span className="h-2 w-2 rounded-full bg-primary-foreground/80"></span>
                    Answers from the store&apos;s FAQ
                  </p>
               </div>
            </div>

            {/* Chat Messages Area */}
            <div className="relative min-h-0 flex-1 bg-muted">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-30"
              style={{
                backgroundImage: "radial-gradient(var(--primary) 0.8px, transparent 0.8px)",
                backgroundSize: "20px 20px",
              }}
            />
            <div
              ref={scrollRef}
              className="absolute inset-0 overflow-y-auto space-y-6 scroll-smooth p-6 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                 {messages.map((msg) => (
                   <div key={msg.id} className={`sf-fade-up flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}>
                     <div className={`
 max-w-[80%] p-4 rounded-2xl shadow-sm relative
 ${msg.sender ==="user"
 ?"bg-primary text-primary-foreground rounded-br-sm ml-auto"
 :"bg-card border border-border/80 text-card-foreground rounded-tl-sm mr-auto"
 }
`}>
                       <p className="text-sm leading-relaxed font-medium" {...(msg.id === "welcome" ? attrsFor(edit, "welcomeMessage") : msg.id.startsWith("b-q") ? attrsFor(edit, `list:items:${Number(msg.id.slice(3)) - 1}:answer`) : {})}>{msg.text}</p>
                     </div>
                   </div>
                 ))}

                 {/* Typing Indicator */}
                 {isTyping && (
                   <div key="typing" className="sf-fade-in flex justify-start">
                     <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-border/80 bg-card p-4 shadow-sm">
                       <span className="h-2 w-2 rounded-full bg-muted-foreground/40 motion-safe:animate-pulse" />
                       <span className="h-2 w-2 rounded-full bg-muted-foreground/40 motion-safe:animate-pulse [animation-delay:150ms]" />
                       <span className="h-2 w-2 rounded-full bg-muted-foreground/40 motion-safe:animate-pulse [animation-delay:300ms]" />
                     </div>
                   </div>
                 )}
            </div>
            </div>
          </Reveal>

        </div>
      </Container>
    </section>
  );
}
