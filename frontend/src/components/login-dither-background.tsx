import Dither from "./Dither";

/** Branded dither backdrop for the login hero panel (#3758f9 primary on navy). */
export function LoginDitherBackground() {
  return (
    <div className="absolute inset-0">
      <Dither
        waveColor={[0.22, 0.35, 0.98]}
        disableAnimation={false}
        enableMouseInteraction
        mouseRadius={0.35}
        colorNum={5}
        pixelSize={2}
        waveAmplitude={0.28}
        waveFrequency={2.8}
        waveSpeed={0.04}
      />
      <div className="absolute inset-0 bg-[#090E34]/55" />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.55) 1px, transparent 0)",
          backgroundSize: "32px 32px",
        }}
      />
      <div className="absolute inset-y-0 right-0 w-40 bg-gradient-to-l from-black/30 to-transparent" />
    </div>
  );
}
