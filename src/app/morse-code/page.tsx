import { MorseSignalControls } from "@/components/MorseSignalControls";

export default function MorseCodePage() {
  return (
    <main className="page-shell">
      <header className="page-heading">
        <div>
          <span className="section-label">OPTIONAL SIGNAL</span>
          <h1>MORSE</h1>
        </div>
      </header>
      <MorseSignalControls />
      <section className="panel morse-page">
        <details>
          <summary>Morse alphabet</summary>
          <p>A ·− &nbsp; B −··· &nbsp; C −·−· &nbsp; D −·· &nbsp; E · &nbsp; F ··−· &nbsp; G −−· &nbsp; H ···· &nbsp; I ·· &nbsp; J ·−−− &nbsp; K −·− &nbsp; L ·−·· &nbsp; M −− &nbsp; N −· &nbsp; O −−− &nbsp; P ·−−· &nbsp; Q −−·− &nbsp; R ·−· &nbsp; S ··· &nbsp; T − &nbsp; U ··− &nbsp; V ···− &nbsp; W ·−− &nbsp; X −··− &nbsp; Y −·−− &nbsp; Z −−··</p>
        </details>
      </section>
    </main>
  );
}
