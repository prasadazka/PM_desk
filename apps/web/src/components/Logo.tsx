import logo from '../assets/azkashine-logo.png';

/**
 * The AZKASHINE wordmark.
 *
 * The supplied file is 133x37, and the "SOFTWARE & SERVICES PVT. LTD." line
 * inside it is only about seven pixels tall. Scaled down it turns to mush, and
 * scaled up it blurs, so the mark is drawn at its own size everywhere and the
 * layout is asked to make room rather than the other way round. If a larger
 * file or an SVG turns up, raise `WIDTH` and the rest follows.
 *
 * `alt` is empty where a visible heading already names the company, so a screen
 * reader does not announce it twice.
 */
const WIDTH = 133;
const HEIGHT = 37;

export function Logo({ alt = 'AZKASHINE Software & Services Pvt. Ltd.' }: { alt?: string }) {
  return (
    <img
      src={logo}
      width={WIDTH}
      height={HEIGHT}
      alt={alt}
      // Width and height are set above so the row never reflows once the
      // image arrives; `shrink-0` keeps a narrow phone from squeezing it.
      className="block h-[37px] w-[133px] shrink-0"
    />
  );
}
