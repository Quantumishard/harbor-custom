import { Globe, Laptop, Monitor, MonitorSmartphone, Smartphone, Tablet, Tv } from "lucide-react";

export function deviceIcon(platform: string) {
  if (/tv|webos|tizen|roku/i.test(platform)) return Tv;
  if (/tablet|ipad/i.test(platform)) return Tablet;
  if (/android|ios|phone/i.test(platform)) return Smartphone;
  if (/laptop|macbook/i.test(platform)) return Laptop;
  if (/windows|mac|linux|desktop|pc/i.test(platform)) return Monitor;
  if (/web|browser/i.test(platform)) return Globe;
  return MonitorSmartphone;
}
