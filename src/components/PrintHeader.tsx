import "./PrintHeader.css";

/**
 * School header + form title. Only appears when printing.
 * The logo is optional: save it as public/nu-logo.png. If the file is missing, it is skipped.
 */
export default function PrintHeader({
  title,
  subtitle,
  photo,
}: {
  title: string;
  /** Small line under the title, e.g. the section and the print date. */
  subtitle?: string;
  photo?: string;
}) {
  // photo === undefined: no photo box at all. "" : an empty box. A data URL: the picture.
  const showPhoto = photo !== undefined;
  const titleEl = <div className="print-header-title">{title}</div>;

  return (
    <div className="print-header">
      <div className={showPhoto ? "print-header-top has-photo" : "print-header-top"}>
        <div className="print-header-brand">
          <img
            className="print-header-logo"
            src="/nu-logo.png"
            alt=""
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
          <div className="print-header-text">
            <div>National University</div>
            <div>College of Computing and Information Technologies</div>
          </div>
        </div>

        {showPhoto && (
          <div className="print-header-photo">
            {photo ? <img src={photo} alt="" /> : <span>2x2 PHOTO</span>}
          </div>
        )}

        {/* With a photo, the title sits across the middle of the page, level with the photo's bottom */}
        {showPhoto && titleEl}
      </div>
      {!showPhoto && titleEl}
      {subtitle && <div className="print-header-sub">{subtitle}</div>}
    </div>
  );
}