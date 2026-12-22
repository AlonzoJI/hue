import { isIPv4, isIPv6 } from 'node:net';

// Who a daily limit counts against. One person on IPv6 usually holds a whole /64 block, so
// counting each full address separately would let them skip every limit. IPv4 written as an
// IPv6 address (::ffff:1.2.3.4) counts as the plain IPv4 address.

/** The eight 16-bit groups of an IPv6 address, or null if it can't be read. */
const ipv6Groups = (address: string): number[] | null => {
  let text = address.toLowerCase().split('%')[0];
  // A trailing IPv4 part, as in ::ffff:1.2.3.4, becomes two groups.
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const parts = v4[1].split('.').map(Number);
    text = `${text.slice(0, -v4[1].length)}${((parts[0] << 8) | parts[1]).toString(16)}:${((parts[2] << 8) | parts[3]).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const read = (part: string | undefined) => (part ? part.split(':').map(group => parseInt(group, 16)) : []);
  const front = read(head);
  const back = read(tail);
  const groups = tail === undefined ? front : [...front, ...Array(8 - front.length - back.length).fill(0), ...back];
  return groups.length === 8 && groups.every(group => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : null;
};

/** The key a visitor's daily limits count against: the IPv4 address, or the IPv6 /64 block. */
export const limitKey = (ip: string): string => {
  const address = ip.trim().replace(/^\[|\]$/g, '');
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return `other:${address.toLowerCase()}`;
  const groups = ipv6Groups(address);
  if (!groups) return `other:${address.toLowerCase()}`;
  const mappedIPv4 = groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff;
  if (mappedIPv4) return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.');
  return `${groups.slice(0, 4).map(group => group.toString(16)).join(':')}::/64`;
};
