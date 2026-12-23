import { useQuery } from "@tanstack/react-query";
import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { ExportTab } from "@/components/authority/export-tab";
import { OverviewTab } from "@/components/authority/overview-tab";
import { RunsTab } from "@/components/authority/runs-tab";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getRunEvents } from "@/lib/api";

export function AuthorityPage() {
  const { data: events, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ["authority"],
    queryFn: getRunEvents,
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-medium">Service authority</h1>
          <p className="text-sm text-muted-foreground">Full visibility across builds and runs.</p>
        </div>
        <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCwIcon data-icon="inline-start" />
          Refresh
        </Button>
      </div>

      {isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : null}

      {error ? (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>Could not load telemetry</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : null}

      {events ? (
        <Tabs defaultValue="overview">
          <TabsList className="!h-auto w-full flex-wrap justify-start">
            <TabsTrigger className="!h-auto" value="overview">Overview</TabsTrigger>
            <TabsTrigger className="!h-auto" value="runs">Runs</TabsTrigger>
            <TabsTrigger className="!h-auto" value="export">Export</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="pt-2">
            <OverviewTab events={events} />
          </TabsContent>
          <TabsContent value="runs" className="pt-2">
            <RunsTab events={events} />
          </TabsContent>
          <TabsContent value="export" className="pt-2">
            <ExportTab events={events} />
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  );
}
