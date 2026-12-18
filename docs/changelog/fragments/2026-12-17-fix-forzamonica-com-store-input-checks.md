### fix(forzamonica.com): validate store input before Shopify and Loops calls

The store server functions now check their input with Zod schemas before the handler runs. A refused
input makes no call to Shopify or Loops. The rules:

- A variant or a cart line is a Shopify global ID of that type.
- A quantity is a whole number from 1 to 999.
- A cart note holds at most 5000 characters, which is the Shopify limit.
- A newsletter address is a valid address of at most 254 characters.

A product handle that no product can have gives the same page as an unknown product, with no call to
Shopify. The quantity field stops at 999, and the gift note field stops at 5000 characters. So the
forms do not send a value that the server refuses. The newsletter form now shows its error message
when the server function fails. Before, it stayed on "sending".
