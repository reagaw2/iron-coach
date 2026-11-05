import { NavLink, Outlet } from "react-router-dom";
import { Dumbbell, Home, MessageSquare, TrendingUp, User, Utensils } from "lucide-react";
import Logo from "./Logo";
import { cn } from "@/lib/utils";
import { useCoachInbox } from "@/hooks/useCoachInbox";

function UnreadPin({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn("flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#25d366] px-1 text-[10px] font-bold leading-none text-[#0b141a]", className)}
      aria-label={`${count} unread coach messages`}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

const NAV = [
  { to: "/", label: "Home", icon: Home },
  { to: "/train", label: "Train", icon: Dumbbell },
  { to: "/progress", label: "Progress", icon: TrendingUp },
  { to: "/nutrition", label: "Nutrition", icon: Utensils },
  { to: "/coach", label: "AI Coach", icon: MessageSquare },
  { to: "/profile", label: "Profile", icon: User },
];

export default function AppShell() {
  const { unread } = useCoachInbox();
  return (
    <div className="min-h-screen md:pl-60">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r bg-sidebar p-5 md:flex">
        <Logo />
        <nav className="mt-10 flex flex-col gap-1.5">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                )
              }
            >
              <n.icon className="h-5 w-5" />
              {n.label}
              {n.to === "/coach" && <UnreadPin count={unread} className="ml-auto" />}
            </NavLink>
          ))}
        </nav>
      </aside>

      <header className="sticky top-0 z-20 border-b bg-background/95 px-4 py-3 backdrop-blur md:hidden">
        <Logo />
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-5 md:px-8 md:pb-10 md:pt-8">
        <Outlet />
      </main>

      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur md:hidden">
        <div className="grid grid-cols-6">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-medium",
                  isActive ? "text-primary" : "text-muted-foreground"
                )
              }
            >
              <span className="relative">
                <n.icon className="h-5 w-5" />
                {n.to === "/coach" && <UnreadPin count={unread} className="absolute -right-2.5 -top-2 ring-2 ring-card" />}
              </span>
              {n.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
