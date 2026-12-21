import type { NetworkInterfaceInfo } from "node:os";
import { expect, test } from "vitest";
import { findLanAddresses } from "./lan-address.ts";

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return { address, internal, family: "IPv4", netmask: "", mac: "", cidr: null };
}

const IPV6: NetworkInterfaceInfo = {
  address: "fe80::1",
  internal: false,
  family: "IPv6",
  netmask: "",
  mac: "",
  cidr: null,
  scopeid: 1,
};

test("the real Wi-Fi or cable address comes before virtual adapters and VPNs", () => {
  expect(
    findLanAddresses({
      "vEthernet (WSL)": [ipv4("172.20.0.1")],
      Tailscale: [ipv4("100.100.1.2")],
      Ethernet: [ipv4("192.168.1.5")],
      WLAN: [IPV6, ipv4("192.168.1.6")],
    }),
  ).toEqual(["192.168.1.6", "192.168.1.5", "172.20.0.1", "100.100.1.2"]);
  for (const name of ["Wi-Fi", "WLAN 2", "Ethernet 3", "en0", "eth0", "wlp2s0"]) {
    expect(
      findLanAddresses({ "vEthernet (WSL)": [ipv4("172.20.0.1")], [name]: [ipv4("10.0.0.2")] })[0],
    ).toBe("10.0.0.2");
  }
});

test("only private ranges count as a home network", () => {
  expect(
    findLanAddresses({ Ethernet: [ipv4("172.32.0.1")], "Wi-Fi": [ipv4("172.31.0.1")] }),
  ).toEqual(["172.31.0.1", "172.32.0.1"]);
});

test("addresses that phones cannot use are left out", () => {
  expect(
    findLanAddresses({
      Loopback: [ipv4("127.0.0.1", true)],
      Ethernet: [ipv4("169.254.10.20"), IPV6],
      Empty: undefined,
    }),
  ).toEqual([]);
});
