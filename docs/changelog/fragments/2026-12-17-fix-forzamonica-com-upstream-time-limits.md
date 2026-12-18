### fix(forzamonica.com): limit the wait for Shopify and Loops to 10 seconds

A Storefront API call or a Loops signup that gets no answer in 10 seconds now fails. Before, both
calls waited with no limit. The Storefront call throws a `StorefrontError`, so a cart action shows
its error text and a page load shows the error page. The Loops signup resolves `false`, so the
newsletter form shows its error state.
