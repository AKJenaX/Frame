export function StudioArt({ type }: { type: string }) {
  return (
    <div className={`art ${type}`} aria-hidden="true">
      {type === "bottle" ? (
        <>
          <div className="shadow" />
          <div className="plinth" />
          <div className="perfume">
            <span className="cap" />
            <span className="bottle-label">
              MUSE<span>EAU DE PARFUM</span>
            </span>
          </div>
          <div className="sun-line" />
        </>
      ) : type === "landscape" ? (
        <>
          <div className="sun" />
          <div className="mountain far" />
          <div className="lake" />
          <div className="mountain near" />
          <div className="house">
            <i />
          </div>
        </>
      ) : (
        <>
          <div className="orb-pedestal" />
          <div className="glass-orb" />
          <div className="orbit" />
        </>
      )}
    </div>
  );
}
