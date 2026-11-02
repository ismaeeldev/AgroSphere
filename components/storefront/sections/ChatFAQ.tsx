"use client";

import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Container } from "@/components/shared/Container";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { Bot, Sparkles, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
export function ChatFAQ({ content }: { content: ResolvedSection<"chat-faq"> }) {
  const { ref, controls, variants } = useScrollReveal();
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
    }, 1200); 
  }

  return (
    <section className="section-padding relative overflow-hidden bg-background">
      <Container className="relative z-10">
        
        <motion.div
          ref={ref}
          initial="hidden"
          animate={controls}
          variants={variants}
          className="text-center max-w-2xl mx-auto mb-16"
        >
          {body.eyebrow && (
            <Badge className="mb-4 border-none bg-secondary px-4 py-1.5 text-sm font-semibold uppercase tracking-wide text-secondary-foreground hover:bg-secondary/90">
              {body.eyebrow}
            </Badge>
          )}
          <h2 className="mb-4 text-3xl font-extrabold text-foreground md:text-4xl">
            <Highlighted text={headline} highlight={body.highlight} />
          </h2>
          {subheadline && <p className="text-lg text-foreground/70">{subheadline}</p>}
        </motion.div>

        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* FAQ Suggestions Panel (Left / Top) */}
          <div className="lg:col-span-4 flex flex-col gap-3">
            <h3 className="text-sm font-bold text-foreground/40 uppercase tracking-widest mb-2 pl-2 flex items-center gap-2">
              <Sparkles size={14} className="text-secondary" /> Suggested Prompts
            </h3>
            
            {FAQ_DATA.map((faq) => {
              const isAsked = messages.some(m => m.id === `u-${faq.id}`);
              return (
                 <button
                  key={faq.id}
                  onClick={() => handleAsk(faq.id)}
                  disabled={isTyping || isAsked}
                  className={`text-left p-4 rounded-2xl border transition-all duration-300 flex items-center justify-between group
 ${isAsked
 ?"opacity-50 cursor-not-allowed bg-muted border-border"
 :"bg-card border-border hover:border-secondary/50 hover:shadow-xl hover:-translate-y-1 cursor-pointer"
 }
`}
                 >
                   <span className={`text-sm font-bold transition-colors ${isAsked ?"text-muted-foreground":"text-foreground group-hover:text-primary"}`}>
                     "{faq.question}"
                   </span>
                   {!isAsked && <Send className="w-4 h-4 text-secondary opacity-0 group-hover:opacity-100 transition-opacity" />}
                 </button>
              )
            })}
          </div>

          {/* Chat Interface Mockup (Right / Bottom) */}
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            viewport={{ once: true, margin: "-50px" }}
            className="lg:col-span-8 bg-muted border border-border/60 rounded-[32px] overflow-hidden shadow-2xl shadow-primary/5 flex flex-col h-[550px] relative"
          >
            
            {/* Premium Chat Header */}
            <div className="bg-primary p-5 flex items-center gap-4 shadow-md z-10">
               <div className="w-12 h-12 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20 shadow-inner">
                 <Bot className="text-primary-foreground w-6 h-6" />
               </div>
               <div>
                  <h3 className="text-primary-foreground font-extrabold text-lg">{body.assistantName}</h3>
                  <p className="text-secondary text-xs flex items-center gap-1.5 font-medium">
                    <span className="w-2 h-2 rounded-full bg-secondary animate-pulse shadow-[0_0_8px_var(--secondary)]"></span>
                    Agent Online
                  </p>
               </div>
            </div>

            {/* Chat Messages Area */}
            <div 
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-6 space-y-6 scroll-smooth [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
              // Add a very subtle agriculture-themed dot pattern purely via CSS
              style={{ 
                backgroundImage: 'radial-gradient(var(--primary) 0.8px, transparent 0.8px)', 
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 10px 10px',
                backgroundColor: 'var(--muted)',
                opacity: 0.95
              }}
            >
               <AnimatePresence initial={false}>
                 {messages.map((msg) => (
                   <motion.div
                     key={msg.id}
                     initial={{ opacity: 0, y: 15, scale: 0.95 }}
                     animate={{ opacity: 1, y: 0, scale: 1 }}
                     transition={{ duration: 0.3, type: "spring", stiffness: 300, damping: 25 }}
                     className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
                   >
                     <div className={`
 max-w-[80%] p-4 rounded-2xl shadow-sm relative
 ${msg.sender ==="user"
 ?"bg-secondary text-secondary-foreground rounded-br-sm ml-auto"
 :"bg-card border border-border/80 text-card-foreground rounded-tl-sm mr-auto"
 }
`}>
                       <p className="text-sm leading-relaxed font-medium">{msg.text}</p>
                     </div>
                   </motion.div>
                 ))}

                 {/* Typing Indicator */}
                 {isTyping && (
                   <motion.div
                     key="typing"
                     initial={{ opacity: 0, y: 15, scale: 0.95 }}
                     animate={{ opacity: 1, y: 0, scale: 1 }}
                     exit={{ opacity: 0, scale: 0.9 }}
                     transition={{ duration: 0.2 }}
                     className="flex justify-start"
                   >
                     <div className="bg-card border border-border/80 p-4 rounded-2xl rounded-tl-sm shadow-sm flex items-center gap-2">
                       <span className="w-2 h-2 bg-muted-foreground/30 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                       <span className="w-2 h-2 bg-muted-foreground/30 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                       <span className="w-2 h-2 bg-muted-foreground/30 rounded-full animate-bounce"></span>
                     </div>
                   </motion.div>
                 )}
               </AnimatePresence>
            </div>
          </motion.div>

        </div>
      </Container>
    </section>
  );
}
