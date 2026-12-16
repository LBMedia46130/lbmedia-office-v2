export const testAddress = "contact@lbmedia.fr";
export function reservedRecipient(address: string) {
  return address.trim().toLowerCase().replaceAll('"', "") === testAddress;
}
