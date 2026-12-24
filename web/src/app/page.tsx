import { Home } from "@/components/Home";

// Static: nothing of the visitor is read here. A visitor with a session cookie
// is sent to `/home-signed-in` under the same address (proxy.ts).
export default function HomePage() {
  return <Home visitor={null} />;
}
