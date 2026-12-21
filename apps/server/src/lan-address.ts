import type { NetworkInterfaceInfo } from "node:os";

type Interfaces = Readonly<Record<string, readonly NetworkInterfaceInfo[] | undefined>>;

const HOME_NETWORK = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
/** The address a device gives itself when it has no network. */
const NO_NETWORK = /^169\.254\./;
// Matched from the start of the name, so "vEthernet (WSL)" does not count as Ethernet.
const WIFI = /^(wi-?fi|wlan|wlp|wireless|drahtlos)/i;
const CABLE = /^(ethernet|eth\d|en[ops]?\d)/i;

/**
 * This computer's IPv4 addresses, the one that phones can most likely reach first. Adapters of
 * WSL, Hyper-V or a VPN look like real ones, so the others are returned too and not hidden.
 */
export function findLanAddresses(interfaces: Interfaces): string[] {
  return Object.entries(interfaces)
    .flatMap(([name, addresses = []]) =>
      addresses
        .filter((info) => info.family === "IPv4" && !info.internal)
        .filter((info) => !NO_NETWORK.test(info.address))
        .map(({ address }) => ({ address, rank: rank(name, address) })),
    )
    .sort((a, b) => a.rank - b.rank)
    .map(({ address }) => address);
}

/** Lower is better. */
function rank(name: string, address: string): number {
  const adapter = WIFI.test(name) ? 0 : CABLE.test(name) ? 1 : 2;
  return HOME_NETWORK.test(address) ? adapter : adapter + 3;
}
