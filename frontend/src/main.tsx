import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import AuthGate from "./auth/AuthGate";
import { ComfortProvider } from "./data/Comfort";
import { MiloDataProvider } from "./data/MiloDataContext";
import { VoiceProvider } from "./voice/VoiceContext";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* BrowserRouter lets each screen have its own address, like /my-day */}
    <BrowserRouter>
      {/* AuthGate shows the login screen until someone is logged in */}
      <AuthGate>
        {/* ComfortProvider: text size, contrast, captions, how long Milo waits while you speak */}
        <ComfortProvider>
          {/* MiloDataProvider holds the data every screen shares */}
          <MiloDataProvider>
            {/* VoiceProvider runs the spoken conversation: listening, and saying Milo's answers out loud */}
            <VoiceProvider>
              <App />
            </VoiceProvider>
          </MiloDataProvider>
        </ComfortProvider>
      </AuthGate>
    </BrowserRouter>
  </StrictMode>
);
