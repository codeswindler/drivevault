import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Appears once the page has scrolled well down. In the borrower portal it sits
 * above the chat button; on staff pages it takes the bottom-right corner, clear
 * of the centred next-step bar.
 */
export function BackToTop({ aboveChat = false }: { aboveChat?: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 600);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <AnimatePresence>
      {show && (
        <motion.button
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          data-testid="button-back-to-top"
          aria-label="Back to top"
          title="Back to top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className={cn(
            "fixed z-40 grid h-11 w-11 place-items-center rounded-full bg-white text-slate-700 shadow-lg shadow-slate-900/15 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-primary",
            aboveChat ? "bottom-[5.5rem] right-[1.5625rem] sm:bottom-[6.25rem] sm:right-[1.8125rem]" : "bottom-6 right-6",
          )}
        >
          <ArrowUp className="h-5 w-5" />
        </motion.button>
      )}
    </AnimatePresence>
  );
}
