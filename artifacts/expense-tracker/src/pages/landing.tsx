import { useLocation } from "wouter";
import { useI18n } from "@/i18n";

export default function LandingPage() {
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const l = t.app.landing;

  return (
    <div className="relative min-h-screen flex flex-col bg-background">
      <div className="relative z-10 flex items-center gap-3 px-6 py-4 border-b border-border/40">
        <img src="/logo.png" alt="AIDC" className="h-8 w-8 rounded-lg" />
        <span className="text-sm font-semibold text-foreground tracking-wide">AIDC</span>
      </div>

      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-10 gap-8">
        <div className="relative">
          <div className="absolute inset-0 rounded-3xl bg-primary/20 blur-2xl scale-125" />
          <img
            src="/logo.png"
            alt="Magic Travel Expense Manager"
            className="relative h-24 w-24 rounded-3xl shadow-2xl border border-primary/30"
          />
        </div>

        <div className="text-center space-y-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            AIDC · ລະບົບການເດີນທາງ
          </p>
          <h1 className="text-2xl font-bold text-foreground">
            Magic Travel Expense Manager
          </h1>
          <p className="text-sm text-muted-foreground max-w-xs mx-auto leading-relaxed">
            {l.tagline}
          </p>
        </div>

        <button
          onClick={() => setLocation("/sign-in")}
          className="h-12 px-10 rounded-xl bg-primary text-primary-foreground font-bold text-base hover:bg-primary/90 active:scale-95 transition-all shadow-lg shadow-primary/20"
        >
          {l.signIn}
        </button>
      </div>

      <div className="relative z-10 px-6 py-4 text-center border-t border-border/40">
        <p className="text-[10px] text-muted-foreground/60">
          © {new Date().getFullYear()} AIDC · Agricultural & Infrastructure Development Company
        </p>
      </div>
    </div>
  );
}
