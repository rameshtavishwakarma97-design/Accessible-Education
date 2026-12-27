import { useEffect, useState } from "react";
import { Link } from "wouter";
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "@shared/lessonContract";
import {
  listOfflineBundles,
  useOnlineStatus,
  type StoredOfflineBundle,
} from "@/lib/offline-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HardDrive, WifiOff, ArrowRight } from "lucide-react";

export function OfflinePacksBanner({ alwaysShowWhenOffline = true }: { alwaysShowWhenOffline?: boolean }) {
  const isOnline = useOnlineStatus();
  const [bundles, setBundles] = useState<StoredOfflineBundle[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listOfflineBundles().then((rows) => {
      if (!cancelled) {
        setBundles(rows);
        setLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  if (!loaded) return null;
  if (isOnline && bundles.length === 0) return null;
  if (!isOnline && !alwaysShowWhenOffline && bundles.length === 0) return null;

  return (
    <section
      aria-label="Offline study packs"
      className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
        isOnline
          ? "border-border bg-card"
          : "border-primary/40 bg-accent/50"
      }`}
      data-testid="offline-packs-banner"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isOnline ? (
            <HardDrive className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          ) : (
            <WifiOff className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          )}
          <h2 className="text-sm font-medium text-foreground">
            {isOnline
              ? `Saved for Offline Study (${bundles.length})`
              : "You are offline — Saved Study Packs"}
          </h2>
        </div>
        {!isOnline && (
          <Badge variant="outline" className="font-mono text-xs">
            Offline Mode
          </Badge>
        )}
      </div>

      {bundles.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No chapters are saved on this device yet. When you reconnect, open any chapter and click
          "Save Offline" to read without internet.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {bundles.map((row) => {
            const langMeta = SUPPORTED_LANGUAGES[row.language as SupportedLanguage];
            return (
              <Link
                key={row.key}
                href={`/student/content/${row.contentId}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 hover:border-primary/50 transition-colors"
                data-testid={`offline-pack-${row.contentId}`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">
                    {row.bundle.title}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {langMeta ? `${langMeta.name} (${langMeta.nativeName})` : row.language.toUpperCase()}
                    {" · "}
                    {row.bundle.approximateSizeKb} KB
                  </p>
                </div>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" tabIndex={-1}>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
