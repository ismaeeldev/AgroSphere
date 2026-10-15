import { Hero } from "@/components/storefront/sections/Hero";
import { Categories } from "@/components/storefront/sections/Categories";
import { CropSolutions } from "@/components/storefront/sections/CropSolutions";
import { Products } from "@/components/storefront/sections/Products";
import { WhyChoose } from "@/components/storefront/sections/WhyChoose";
import { AIChatbotFeature } from "@/components/storefront/sections/AIChatbotFeature";
import { Testimonials } from "@/components/storefront/sections/Testimonials";
import { Newsletter } from "@/components/storefront/sections/Newsletter";
import { ChatFAQ } from "@/components/storefront/sections/ChatFAQ";
import { Contact } from "@/components/storefront/sections/Contact";
import { ScrollStack } from '@/components/shared/animation/scrollStack';


export default function Home() {
  return (
    <>
      <Hero />

      {/* 🔥 STACK EXPERIENCE START */}
      <ScrollStack>
        <Categories />
        <Products />
        <WhyChoose />
      </ScrollStack>
      {/* 🔥 STACK EXPERIENCE END */}

      {/* <AIChatbotFeature /> */}
      <CropSolutions />
      <Testimonials />
      <ChatFAQ />
      <Newsletter />
      <Contact />
    </>
  );
}
