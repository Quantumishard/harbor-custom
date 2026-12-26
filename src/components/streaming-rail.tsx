import type { ReactNode } from "react";
import { Row } from "@/components/row";
import { ServiceLogo } from "@/components/service-logo";
import type { StreamingService } from "@/lib/settings";
import { useViewActions } from "@/lib/view";

export function StreamingRail({
  title,
  services,
}: {
  title: ReactNode;
  services: StreamingService[];
}) {
  const { openService } = useViewActions();
  if (services.length === 0) return null;

  return (
    <Row title={title} min={172} shape="service" scrollKey="home:streaming" alwaysActive>
      {services.map((svc) => (
        <ServiceTile key={svc} service={svc} onOpen={() => openService(svc)} />
      ))}
    </Row>
  );
}

function ServiceTile({ service, onOpen }: { service: StreamingService; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="harbor-service-tile group flex h-20 w-full items-center justify-center rounded-xl bg-elevated/40 transition-colors duration-200 hover:bg-elevated"
    >
      <ServiceLogo service={service} height={26} />
    </button>
  );
}
