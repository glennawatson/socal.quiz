import { Navigate } from "react-router";
import { ImagePlusIcon, LayersIcon, TrophyIcon } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Layout";
import { IllustrationImage } from "@/components/EmptyState";

const Highlights = [
  { icon: LayersIcon, title: "Rounds that flow", text: "Group questions into timed rounds and reorder them by dragging." },
  { icon: ImagePlusIcon, title: "Pictures in seconds", text: "Drop, paste or link images for questions, answers and reveals." },
  { icon: TrophyIcon, title: "See what players see", text: "A live Discord preview shows each question as it will appear." },
] as const;

/** The sign-in page: what the editor does, and one button to sign in with Discord. */
export function LoginPage() {
  const { token, login, isLoading } = useAuth();

  if (isLoading) {
    return null;
  }

  if (token) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="stage-glow relative min-h-screen overflow-hidden bg-background">
      <div className="mx-auto grid min-h-screen max-w-7xl items-center gap-10 px-6 py-10 lg:grid-cols-[1fr_1.1fr]">
        <div className="relative z-10">
          <Logo className="mb-10" />
          <h1 className="text-5xl font-extrabold leading-[1.05] lg:text-6xl">
            Build quizzes your server <span className="text-gradient">can't stop playing.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg text-muted-foreground">
            Write questions, add pictures, plan rounds and watch them come to life in Discord. Quizmasters sign in
            with their Discord account.
          </p>
          <Button size="lg" className="mt-8" onClick={() => void login()}>
            <DiscordMark />
            Sign in with Discord
          </Button>

          <div className="mt-12 grid gap-4 sm:grid-cols-3">
            {Highlights.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-3xl bg-surface-low p-4">
                <div className="mb-3 grid size-10 place-items-center rounded-2xl bg-secondary text-secondary-foreground">
                  <Icon className="size-5" />
                </div>
                <div className="font-display font-semibold">{title}</div>
                <div className="mt-1 text-sm text-muted-foreground">{text}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative hidden lg:block">
          <div className="absolute -inset-10 rounded-full bg-primary/10 blur-3xl" />
          <IllustrationImage
            name="login-hero"
            className="relative aspect-[3/2] w-full rounded-[2.5rem] object-cover shadow-2xl shadow-primary/20"
          />
        </div>
      </div>
    </div>
  );
}

/** Discord's logo mark, drawn inline so it follows the button's text colour. */
function DiscordMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-current">
      <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4a12.9 12.9 0 0 1-2 1L18 21a19.8 19.8 0 0 0 6-3c.5-5.1-.8-9.6-3.7-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />
    </svg>
  );
}
