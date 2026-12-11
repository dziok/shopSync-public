import { useEffect, useState } from "react";
import axios from "axios";
import { API_URL } from "./config";

const endpoint = API_URL + "/auth/stations";
const headers = (token: string) => ({ Authorization: "Bearer " + token });
function stationId() {
    let id = localStorage.getItem("shopSync.stationId");
    if (!id) {
        id = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, "0")).join("");
        localStorage.setItem("shopSync.stationId", id);
    }
    return id;
}
const stationName = () => localStorage.getItem("shopSync.stationName") || "Stanowisko " + stationId().slice(0, 6);
function report(token: string) {
    return axios.post(endpoint, { id: stationId(), name: stationName() }, { headers: headers(token) });
}
export function useStationPresence(token: string) {
    useEffect(() => {
        if (!token) return;
        const ping = () => { void report(token).catch(() => {}); };
        ping();
        const timer = setInterval(ping, 45000);
        return () => clearInterval(timer);
    }, [token]);
}
type Station = { name: string; since: number; lastSeen: number };
export function Stations({ token }: { token: string }) {
    const [name, setName] = useState(stationName);
    const [rows, setRows] = useState<Station[]>([]);
    const [error, setError] = useState("");
    const [revision, refresh] = useState(0);
    useEffect(() => {
        let active = true;
        const load = async () => {
            try {
                const { data } = await axios.get<Station[]>(endpoint, { headers: headers(token) });
                if (active) { setRows(data); setError(""); }
            } catch { if (active) setError("Nie udało się odczytać stanowisk."); }
        };
        void load();
        const timer = setInterval(load, 15000);
        return () => { active = false; clearInterval(timer); };
    }, [token, revision]);
    return <section><h3>Aktywne stanowiska</h3>
        <label>Nazwa tego stanowiska <input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
        <button type="button" disabled={!name.trim()} onClick={async () => {
            localStorage.setItem("shopSync.stationName", name.trim());
            try { await report(token); refresh(n => n + 1); } catch { setError("Nie udało się zgłosić nazwy na serwerze."); }
        }}>Zapisz nazwę</button>
        {error && <p role="alert">{error}</p>}
        <table><thead><tr><th>Stanowisko</th><th>Połączone od</th><th>Ostatni kontakt</th></tr></thead>
        <tbody>{rows.map((row,i) => <tr key={i}><td>{row.name}</td><td>{new Date(row.since).toLocaleString("pl-PL")}</td><td>{new Date(row.lastSeen).toLocaleTimeString("pl-PL")}</td></tr>)}</tbody></table>
    </section>;
}
