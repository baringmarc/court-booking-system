/** T46.6: how a player can pay, named from the venue's online payments switch. Used by the venue page and both checkouts. */
export function paymentMethodsPhrase(online: boolean): string {
  return online
    ? 'online with a card, GCash or Maya, or by bank transfer'
    : 'with GCash, Maya or a bank transfer'
}
