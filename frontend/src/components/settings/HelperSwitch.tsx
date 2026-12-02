// For helpers and testing: show what Milo looked up and remembered, under its replies.

import { useMilo } from "../../data/MiloDataContext";

export default function HelperSwitch() {
  const { showDetails, setShowDetails } = useMilo();
  return (
      <div className="panel helper-panel">
        <label className="switch">
          <input type="checkbox" checked={showDetails} onChange={(e) => setShowDetails(e.target.checked)} />
          <span>Show what Milo looked up and remembered</span>
        </label>
        <p className="panel__note">
          Adds small notes and links under Milo's replies in the chat. Useful for helpers and testing. This only
          changes this device.
        </p>
      </div>

  );
}
