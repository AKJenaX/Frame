// A decorative shutter, shared by live operations and pending image decodes.
// No simulated image or inferred percentage.
export function Exposure() {
  return (
    <i className="exposure" aria-hidden="true">
      <i className="exposure-light" />
      <i className="exposure-frames">
        <i />
        <i />
        <i />
      </i>
    </i>
  );
}
