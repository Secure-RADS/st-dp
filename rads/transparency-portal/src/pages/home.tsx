import { Link } from "react-router-dom";
import { ArrowRightIcon, ShieldCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function HomePage() {
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h1 className="font-heading text-3xl font-medium">RADS transparency</h1>
        <p className="max-w-2xl text-muted-foreground">
          The service authority can inspect every build and run of the baseline workflow.
        </p>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheckIcon className="size-5" />
              Service authority
            </CardTitle>
            <CardDescription>Full run timelines, failures, and exports.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" render={<Link to="/authority" />}>
              Open dashboard
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
