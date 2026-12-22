// Ordena con IA un texto dictado o escrito apurado en el celular (ficha de colocación, día de avance de obra):
// corrige lo que el dictado entendió mal, pone puntuación y lo deja prolijo, sin inventar nada.
// No guarda nada: devuelve el texto y la app lo pone en el campo (con "Deshacer").
//   POST /api/ordenar-texto  { texto, campo? }
import Anthropic from "@anthropic-ai/sdk";
import { getCaller, httpError, readJson, sendError } from "./_lib.js";

const MAX_CARACTERES = 8000;

const INSTRUCCIONES = `Sos el asistente de una fábrica de muebles a medida de Argentina (Grupo Aixa). Te pasan un texto que un colocador, \
un operario o el arquitecto de obra dictó por voz o escribió rápido en el celular, para una ficha diaria de obra.

Devolvé el mismo contenido, ordenado y prolijo:
- Corregí las palabras que el dictado entendió mal, sobre todo las del rubro (melamina, MDF, aglomerado, tapacanto, filo ABS, \
herrajes, bisagras, correderas, telescópicas, cantoneras, zócalo, alacena, bajo mesada, placard, vanitory, frentes, cajones, \
estantes, puertas, tiradores, nivelación, escuadra, mesada, revestimiento, etc.).
- Poné puntuación, mayúsculas y ortografía correctas, en español rioplatense y con lenguaje simple de obra.
- Si hay varias tareas o temas, ponelos en una lista con guiones ("- "), un ítem por renglón. Si es una sola idea, dejalo como texto corrido.
- Conservá TODOS los datos: cantidades, medidas, nombres, lugares (planta, piso, unidad, ambiente), horarios y faltantes.
- No inventes nada, no agregues datos, opiniones ni recomendaciones, no saques información, no resumas de más.
- Sacá las muletillas y repeticiones del habla ("eh", "bueno", "o sea", palabras repetidas).
- Respondé SOLO con el texto final, sin títulos, sin comillas y sin explicaciones.`;

const CAMPOS = { trabajo: "Trabajo realizado en el día", pendientes: "Pendientes, faltantes o problemas", detalle: "Detalle del trabajo del día" };

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido" }); }
    await getCaller(req, ["admin", "operario", "arquitecto", "colocador"]);
    const { texto, campo } = await readJson(req);
    const limpio = String(texto || "").trim();
    if (!limpio) throw httpError(400, "No hay texto para ordenar.");
    if (limpio.length > MAX_CARACTERES) throw httpError(400, `El texto es muy largo (máximo ${MAX_CARACTERES} caracteres).`);
    if (!process.env.ANTHROPIC_API_KEY) throw httpError(500, "Falta configurar ANTHROPIC_API_KEY en Vercel.");

    const respuesta = await new Anthropic().messages.create({
      model: "claude-sonnet-5-5",   // rápido: la persona espera con el celular en la mano
      max_tokens: 4000,
      system: INSTRUCCIONES,
      messages: [{ role: "user", content: `Campo de la ficha: ${CAMPOS[campo] || "Texto de la ficha diaria"}\n\nTexto:\n${limpio}` }],
    });
    if (respuesta.stop_reason === "refusal") throw httpError(422, "La IA no pudo ordenar este texto.");
    const resultado = respuesta.content.filter(b => b.type === "text").map(b => b.text).join("").trim();
    if (!resultado) throw httpError(502, "La IA no devolvió texto. Probá de nuevo.");
    res.status(200).json({ texto: resultado });
  } catch (e) {
    if (e instanceof Anthropic.APIError) {
      console.error("Anthropic API error", e.status, e.message);
      const msg = e.status === 401 ? "La clave de Anthropic es inválida." : e.status === 429 ? "La IA está saturada o se agotó el crédito. Probá en un rato." : "Error al consultar a la IA. Probá de nuevo.";
      return res.status(502).json({ error: msg });
    }
    sendError(res, e);
  }
}
