import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/**
 * A newly opened page starts at its top; without this it opens as far down as the page before it was scrolled.
 * Going back or forward is left to the browser, which returns to the place the reader left.
 */
export default function ScrollToTop() {
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  const previous = useRef(pathname);

  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (navigation !== "POP") window.scrollTo(0, 0);
  }, [pathname, navigation]);

  return null;
}
