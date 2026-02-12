import { GoogleGenAI } from "@google/genai";
import { Requisition } from "../types";

export const auditRequisition = async (req: Requisition): Promise<string> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const itemSummary = req.items.map(i => `${i.quantity} ${i.unit} of ${i.name}`).join(', ');
  
  const prompt = `
    Audit this material requisition for an engineering project:
    Title: ${req.title}
    Items: ${itemSummary}
    
    As an AI Procurement Specialist, provide a 2-sentence summary of potential risks or technical advice.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt
    });
    return response.text || "Audit complete. No immediate risks identified.";
  } catch (err) {
    console.error("Gemini Audit Error:", err);
    return "AI Auditor unavailable.";
  }
};

export const chatWithAuditor = async (req: Requisition, question: string, history: {role: string, text: string}[]) => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const chat = ai.chats.create({
    model: "gemini-3-flash-preview",
    config: {
      systemInstruction: `You are the MatFlow AI Auditor. You are helping a ${req.engineer} review a requisition titled "${req.title}". 
      Current items: ${JSON.stringify(req.items)}. 
      Be concise, professional, and focus on logistics, material compatibility, and cost-saving advice.`
    }
  });

  try {
    const response = await chat.sendMessage({ message: question });
    return response.text;
  } catch (err) {
    console.error("Gemini Chat Error:", err);
    throw err;
  }
};