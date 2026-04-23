import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export const generateBio = async (name: string, title: string, skills: string[]) => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Write a short, professional, and catchy 3-sentence bio for a ${title} named ${name}. 
      Key skills to include: ${skills.join(', ')}. 
      Tone: Professional but modern.`,
    });
    return response.text;
  } catch (error) {
    console.error("Gemini bio generation failed", error);
    throw error;
  }
};

export const suggestJobImprovements = async (title: string, description: string) => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `As an HR expert, suggest 3 quick improvements to this job listing to attract more young talent.
      Title: ${title}
      Description: ${description}
      Return only the 3 suggestions as a bulleted list.`,
    });
    return response.text;
  } catch (error) {
    console.error("Gemini job improvement suggestion failed", error);
    throw error;
  }
};
