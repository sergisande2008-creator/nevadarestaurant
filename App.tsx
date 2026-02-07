
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage, Type, FunctionDeclaration, Blob } from '@google/genai';
import { Category, MenuItem, CartItem, Order } from './types';
import { MENU_ITEMS, CATEGORIES } from './constants';

// --- Webhook Configuration ---
const WEBHOOKS = {
  CREATED: 'https://n8n-nevada-n8n.rjsdsx.easypanel.host/webhook/397935c2-1cde-4281-89ae-68ed6c39c4a8',
  ACCEPTED: 'https://n8n-nevada-n8n.rjsdsx.easypanel.host/webhook/59bf7612-fcb4-4d78-a4b5-657048b2b48f',
  DELIVERED: 'https://n8n-nevada-n8n.rjsdsx.easypanel.host/webhook/51d0a199-d465-4481-90bf-4dfc99793c4h' 
};

// --- Audio Utilities ---
const encode = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};

const decode = (base64: string) => {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes;
};

const decodeAudioData = async (data: Uint8Array, ctx: AudioContext, sampleRate: number, numChannels: number): Promise<AudioBuffer> => {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);
  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
};

function createBlob(data: Float32Array): Blob {
  const l = data.length;
  const int16 = new Int16Array(l);
  for (let i = 0; i < l; i++) {
    int16[i] = data[i] * 32768;
  }
  return {
    data: encode(new Uint8Array(int16.buffer)),
    mimeType: 'audio/pcm;rate=16000',
  };
}

// --- Branding Component ---
const NevadaLogo: React.FC<{ className?: string }> = ({ className = "w-24" }) => (
  <div className={`flex flex-col items-center ${className}`}>
    <img 
      src="https://v3b.fal.media/files/b/tiger/qez6Lf9wm8CQAm5vABT7p.jpg" 
      alt="Nevada Automations Logo" 
      className="w-full h-auto object-contain drop-shadow-xl rounded-lg"
      onError={(e) => {
        (e.target as HTMLImageElement).src = "https://placehold.co/400x400/000814/ffffff?text=Nevada+Logo";
      }}
    />
  </div>
);

// --- Tool Declarations ---
const controlOrderTools: FunctionDeclaration[] = [
  {
    name: 'addItemToCart',
    parameters: {
      type: Type.OBJECT,
      description: 'Añade un plato del menú a la comanda actual.',
      properties: {
        itemName: { type: Type.STRING, description: 'Nombre del plato.' },
        quantity: { type: Type.NUMBER, description: 'Cantidad (defecto 1).' },
      },
      required: ['itemName'],
    },
  },
  {
    name: 'removeItemFromCart',
    parameters: {
      type: Type.OBJECT,
      description: 'Elimina un plato de la comanda actual.',
      properties: {
        itemName: { type: Type.STRING, description: 'Nombre del plato a quitar.' },
      },
      required: ['itemName'],
    },
  },
  {
    name: 'showCategory',
    parameters: {
      type: Type.OBJECT,
      description: 'Muestra una categoría del menú.',
      properties: {
        categoryName: { type: Type.STRING, description: 'Categoría: Entrante, Primero, Carne, Pescado, Postre, Bebida, Todos.' },
      },
      required: ['categoryName'],
    },
  },
  {
    name: 'confirmOrder',
    parameters: {
      type: Type.OBJECT,
      description: 'Envía el pedido a cocina definitivamente.',
      properties: {},
    },
  },
];

const LandingPage: React.FC<{ onSelect: (v: 'diners' | 'kds') => void }> = ({ onSelect }) => (
  <div className="flex flex-col items-center justify-center h-full px-8 bg-[#000814] text-white animate-fade-in relative overflow-hidden">
    <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_#0047FF22,_transparent)] opacity-30"></div>
    <div className="mb-12 flex flex-col items-center text-center relative z-10">
      <NevadaLogo className="w-56 mb-6" />
      <p className="text-[10px] text-gray-500 font-bold uppercase tracking-[0.3em] mt-4">EXPERIENCIA GOURMET VIRTUAL</p>
    </div>
    <div className="w-full space-y-4 relative z-10 max-w-xs">
      <button onClick={() => onSelect('diners')} className="w-full py-5 bg-white text-black rounded-2xl font-black uppercase tracking-widest text-xs shadow-2xl active:scale-95 transition-all">
        Entrar como Comensal
      </button>
      <button onClick={() => onSelect('kds')} className="w-full py-5 bg-[#111] border-2 border-gray-800 text-white rounded-2xl font-black uppercase tracking-widest text-xs active:scale-95 transition-all">
        Cocina
      </button>
    </div>
  </div>
);

const TableSelection: React.FC<{ onSelect: (table: string, diners: number) => void, onBack: () => void }> = ({ onSelect, onBack }) => {
  const [table, setTable] = useState<string | null>(null);
  const [diners, setDiners] = useState<number>(2);

  return (
    <div className="flex flex-col items-center justify-center h-full px-8 bg-white text-black animate-fade-in relative">
      <button onClick={onBack} className="absolute top-12 left-8 text-gray-400 p-2"><i className="fas fa-chevron-left text-xl"></i></button>
      {!table ? (
        <>
          <div className="mb-12 text-center">
            <h2 className="font-serif text-3xl font-black mb-2">Seleccione su Mesa</h2>
            <p className="text-[10px] text-blue-600 font-black uppercase tracking-widest">Disponibilidad en tiempo real</p>
          </div>
          <div className="grid grid-cols-2 gap-4 w-full max-w-xs">
            {["01", "02", "03", "04"].map((t) => (
              <button key={t} onClick={() => setTable(t)} className="aspect-square bg-gray-50 border-2 border-gray-100 rounded-[2rem] flex flex-col items-center justify-center gap-2 active:bg-black active:text-white transition-all shadow-sm group">
                <span className="text-[10px] font-black uppercase tracking-widest opacity-40">Mesa</span>
                <span className="text-4xl font-black">{t}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="mb-12 text-center">
            <h2 className="font-serif text-3xl font-black mb-2">¿Cuántos son?</h2>
            <p className="text-[10px] text-blue-600 font-black uppercase tracking-widest">Mesa {table}</p>
          </div>
          <div className="flex items-center gap-8 mb-12">
            <button onClick={() => setDiners(Math.max(1, diners - 1))} className="w-16 h-16 rounded-full border-2 border-gray-100 flex items-center justify-center active:bg-gray-50"><i className="fas fa-minus"></i></button>
            <span className="text-6xl font-black">{diners}</span>
            <button onClick={() => setDiners(diners + 1)} className="w-16 h-16 rounded-full border-2 border-gray-100 flex items-center justify-center active:bg-gray-50"><i className="fas fa-plus"></i></button>
          </div>
          <button onClick={() => onSelect(table, diners)} className="w-full max-w-xs py-5 bg-black text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-2xl active:scale-95 transition-all">
            Empezar Experiencia
          </button>
        </>
      )}
    </div>
  );
};

export default function App() {
  const [view, setView] = useState<'landing' | 'table-select' | 'diners' | 'kds'>('landing');
  const [selectedTable, setSelectedTable] = useState<string>('');
  const [dinersCount, setDinersCount] = useState<number>(1);
  const [activeTab, setActiveTab] = useState<'asistente' | 'carta'>('asistente');
  const [activeCategory, setActiveCategory] = useState<Category>('Todos');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLive, setIsLive] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [currentTime, setCurrentTime] = useState('');

  const cartRef = useRef(cart);
  const tableRef = useRef(selectedTable);
  const dinersRef = useRef(dinersCount);
  
  useEffect(() => { cartRef.current = cart; }, [cart]);
  useEffect(() => { tableRef.current = selectedTable; }, [selectedTable]);
  useEffect(() => { dinersRef.current = dinersCount; }, [dinersCount]);

  useEffect(() => {
    const updateTime = () => setCurrentTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
    updateTime();
    const interval = setInterval(updateTime, 10000);
    return () => clearInterval(interval);
  }, []);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const sourcesRef = useRef(new Set<AudioBufferSourceNode>());
  const sessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopVoice = useCallback(() => {
    if (sessionRef.current) {
        sessionRef.current.close();
        sessionRef.current = null;
    }
    if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
    }
    if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
    }
    if (inputAudioCtxRef.current) {
        inputAudioCtxRef.current.close().catch(() => {});
        inputAudioCtxRef.current = null;
    }
    sourcesRef.current.forEach(s => { try { s.stop(); } catch(e){} });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsLive(false);
    setIsConnecting(false);
  }, []);

  const startVoice = async () => {
    if (isLive || isConnecting) { stopVoice(); return; }
    
    setIsConnecting(true);

    // CRITICAL iOS/ANDROID FIX: Must create Contexts in the same tick as the user gesture
    const outputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
    
    // Resume immediately to "unlock" audio on mobile
    await outputCtx.resume();
    await inputCtx.resume();

    audioCtxRef.current = outputCtx;
    inputAudioCtxRef.current = inputCtx;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Fenrir' } } },
          tools: [{ functionDeclarations: controlOrderTools }],
          systemInstruction: `Eres Nevada, el asistente virtual premium de Nevada Automations. 
          Conoces perfectamente cada plato de nuestra carta, incluyendo sus ingredientes detallados, alérgenos y sugerencias de maridaje. 
          Mesa: ${tableRef.current}. Comensales: ${dinersRef.current}. 
          Tu objetivo es asesorar al cliente con elegancia y gestionar su comanda de forma eficiente. 
          Si preguntan por los ingredientes de un plato, responde con precisión basándote en la siguiente información de la carta:
          ${JSON.stringify(MENU_ITEMS)}`
        },
        callbacks: {
          onopen: () => {
            const source = inputCtx.createMediaStreamSource(stream);
            const scriptProcessor = inputCtx.createScriptProcessor(4096, 1, 1);
            scriptProcessor.onaudioprocess = (e) => {
              if (!sessionRef.current) return;
              const inputData = e.inputBuffer.getChannelData(0);
              const pcmBlob = createBlob(inputData);
              sessionRef.current.sendRealtimeInput({ media: pcmBlob });
            };
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputCtx.destination);
            setIsLive(true);
            setIsConnecting(false);
          },
          onmessage: async (msg: LiveServerMessage) => {
            if (msg.toolCall) {
              for (const fc of msg.toolCall.functionCalls) {
                let result = "ok";
                if (fc.name === 'addItemToCart') {
                  const args = fc.args as { itemName: string; quantity?: number };
                  const item = MENU_ITEMS.find(i => i.name.toLowerCase().includes(args.itemName.toLowerCase()));
                  if (item) addItem(item, args.quantity || 1);
                } else if (fc.name === 'removeItemFromCart') {
                  const args = fc.args as { itemName: string };
                  removeItem(args.itemName);
                } else if (fc.name === 'showCategory') {
                  const args = fc.args as { categoryName: string };
                  const cat = CATEGORIES.find(c => c.toLowerCase().includes(args.categoryName.toLowerCase()));
                  if (cat) { setActiveCategory(cat); setActiveTab('carta'); }
                } else if (fc.name === 'confirmOrder') {
                  result = await confirmOrder();
                }
                if (sessionRef.current) {
                    sessionRef.current.sendToolResponse({ functionResponses: { id: fc.id, name: fc.name, response: { result } } });
                }
              }
            }
            const data = msg.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (data && outputCtx.state !== 'closed') {
              const buf = await decodeAudioData(decode(data), outputCtx, 24000, 1);
              const source = outputCtx.createBufferSource();
              source.buffer = buf;
              source.connect(outputCtx.destination);
              const start = Math.max(nextStartTimeRef.current, outputCtx.currentTime);
              source.start(start);
              nextStartTimeRef.current = start + buf.duration;
              sourcesRef.current.add(source);
              source.onended = () => sourcesRef.current.delete(source);
            }
          },
          onerror: (err) => {
            console.error("Live session error:", err);
            stopVoice();
          },
          onclose: () => stopVoice()
        }
      });
      sessionRef.current = await sessionPromise;
    } catch (e) { 
      console.error("Voice init error:", e);
      stopVoice(); 
    }
  };

  const triggerWebhook = useCallback(async (order: Order, type: keyof typeof WEBHOOKS) => {
    const url = WEBHOOKS[type];
    if (!url) return;

    const payload = {
      Numero_Pedido: order.id,
      Numero_Mesa: order.table,
      Pedido: order.items.map(i => `${i.quantity}x ${i.menuItem.name}`).join(', '),
      Hora_Pedido: order.timestamp,
      Hora_Aceptado: order.acceptedAt || "",
      Hora_Entrega: order.deliveredAt || "",
      Estado: order.status,
      Notas_especiales: order.items.map(i => i.note).filter(Boolean).join(' | '),
      Comensales: order.diners,
      Total_Pedido: order.total
    };

    try {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        mode: 'cors',
        keepalive: true
      });
    } catch (err) {
      // Fallback for some browsers/network conditions
      try {
        await fetch(url, {
          method: 'POST',
          body: JSON.stringify(payload),
          mode: 'no-cors'
        });
      } catch (retryErr) {}
    }
  }, []);

  const addItem = useCallback((item: MenuItem, quantity: number = 1) => {
    setCart(prev => {
      const exists = prev.find(i => i.menuItem.id === item.id);
      if (exists) return prev.map(i => i.menuItem.id === item.id ? { ...i, quantity: i.quantity + quantity } : i);
      return [...prev, { menuItem: item, quantity }];
    });
  }, []);

  const removeItem = useCallback((itemName: string) => {
    setCart(prev => prev.filter(i => !i.menuItem.name.toLowerCase().includes(itemName.toLowerCase())));
  }, []);

  const confirmOrder = useCallback(async () => {
    const currentCart = cartRef.current;
    if (currentCart.length === 0) return "La comanda está vacía.";
    const orderId = Math.floor(Math.random() * 900000 + 100000).toString();
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const order: Order = {
      id: orderId,
      table: tableRef.current || "00",
      items: [...currentCart],
      timestamp: timestamp,
      status: 'Nuevo',
      total: currentCart.reduce((acc, c) => acc + c.menuItem.price * c.quantity, 0),
      diners: dinersRef.current
    };
    setOrders(prev => [order, ...prev]);
    setCart([]);
    triggerWebhook(order, 'CREATED');
    return "Comanda enviada a cocina.";
  }, [triggerWebhook]);

  const updateOrderStatus = useCallback((orderId: string) => {
    setOrders(prev => {
      return prev.map(o => {
        if (o.id === orderId) {
          const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
          let newStatus: Order['status'] = o.status;
          let acceptedAt = o.acceptedAt;
          let deliveredAt = o.deliveredAt;
          let actionToTrigger: keyof typeof WEBHOOKS | null = null;

          if (o.status === 'Nuevo') {
            newStatus = 'Cocinando';
            acceptedAt = now;
            actionToTrigger = 'ACCEPTED';
          } else if (o.status === 'Cocinando') {
            newStatus = 'Completado';
            deliveredAt = now;
            actionToTrigger = 'DELIVERED';
          }

          const updatedOrder = { ...o, status: newStatus, acceptedAt, deliveredAt };
          if (actionToTrigger) triggerWebhook(updatedOrder, actionToTrigger);
          return updatedOrder;
        }
        return o;
      });
    });
  }, [triggerWebhook]);

  if (view === 'landing') return <LandingPage onSelect={(v) => v === 'diners' ? setView('table-select') : setView('kds')} />;
  if (view === 'table-select') return <TableSelection onBack={() => setView('landing')} onSelect={(t, d) => { setSelectedTable(t); setDinersCount(d); setView('diners'); }} />;

  if (view === 'kds') {
    const active = orders.filter(o => o.status !== 'Completado');
    return (
      <div className="app-view bg-[#050505] text-white">
        <div className="safe-pt bg-[#121212] border-b border-gray-800 flex items-center justify-between px-6 py-4 shrink-0">
          <div className="flex items-center gap-4">
             <button onClick={() => setView('landing')} className="text-orange-500 w-8 h-8 flex items-center justify-center"><i className="fas fa-chevron-left"></i></button>
             <h1 className="font-serif font-bold text-sm tracking-widest uppercase">COCINA</h1>
          </div>
          <span className="font-mono font-bold text-lg">{currentTime}</span>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-6 no-scrollbar">
          {active.map(order => (
            <div key={order.id} className="bg-[#151515] rounded-[2rem] border border-gray-800 ticket-shadow flex flex-col animate-slide-up overflow-hidden">
              <div className={`h-2 w-full ${order.status === 'Nuevo' ? 'bg-blue-600' : 'bg-orange-600'}`}></div>
              <div className="p-6 bg-[#1a1a1a]">
                 <div className="flex justify-between items-start mb-1">
                    <h2 className="text-3xl font-black font-serif">Mesa {order.table}</h2>
                    <span className={`text-[10px] font-black uppercase tracking-[0.2em] ${order.status === 'Nuevo' ? 'text-blue-500' : 'text-orange-500'}`}>{order.status}</span>
                 </div>
                 <div className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">
                   {order.timestamp} | #{order.id}
                 </div>
              </div>
              <div className="p-6 space-y-5 bg-[#121212]">
                 {order.items.map((it, idx) => (
                   <div key={idx} className="flex gap-5 items-start">
                      <span className="text-orange-500 font-black text-2xl leading-none w-6">{it.quantity}</span>
                      <span className="text-sm font-bold text-gray-200 uppercase leading-tight tracking-wide">{it.menuItem.name}</span>
                   </div>
                 ))}
              </div>
              <div className="p-5 bg-[#0a0a0a]">
                 <button onClick={() => updateOrderStatus(order.id)} className={`w-full py-5 rounded-2xl font-black text-[11px] tracking-[0.3em] transition-all ${order.status === 'Nuevo' ? 'bg-blue-600 text-white shadow-xl active:scale-95' : 'bg-transparent border border-gray-800 text-gray-500 hover:text-white hover:border-white active:scale-95'}`}>
                   {order.status === 'Nuevo' ? 'ACEPTAR' : 'COMPLETAR'}
                 </button>
              </div>
            </div>
          ))}
          {active.length === 0 && (
             <div className="h-full flex flex-col items-center justify-center opacity-10 py-32 text-center">
                <i className="fas fa-concierge-bell text-7xl mb-6"></i>
                <p className="font-serif italic tracking-[0.4em] uppercase text-xs">Sin pedidos activos</p>
             </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="app-view bg-white text-black">
      <header className="safe-pt bg-white px-6 pb-4 border-b border-gray-100 sticky top-0 z-50">
         <div className="flex justify-between items-center py-4">
            <div className="flex items-center gap-3">
               <div className="w-12 h-12 bg-[#000814] rounded-xl flex items-center justify-center shadow-lg overflow-hidden"><NevadaLogo className="w-full" /></div>
               <div>
                  <h1 className="font-sans font-black text-xl leading-none">Nevada</h1>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[9px] text-blue-600 uppercase font-black tracking-widest">Mesa {selectedTable}</span>
                    <span className="w-1 h-1 bg-gray-300 rounded-full"></span>
                    <span className="text-[9px] text-gray-400 uppercase font-bold">{dinersCount} PAX</span>
                  </div>
               </div>
            </div>
            <button onClick={() => setView('landing')} className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center text-gray-400"><i className="fas fa-home"></i></button>
         </div>
         <div className="flex bg-gray-100 p-1 rounded-2xl">
            <button onClick={() => setActiveTab('asistente')} className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'asistente' ? 'bg-white shadow-sm text-black' : 'text-gray-400'}`}>Asistente</button>
            <button onClick={() => setActiveTab('carta')} className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'carta' ? 'bg-white shadow-sm text-black' : 'text-gray-400'}`}>La Carta</button>
         </div>
      </header>
      <main className="flex-1 overflow-y-auto no-scrollbar p-6 safe-pb pb-32">
         {activeTab === 'asistente' ? (
           <div className="space-y-10 animate-fade-in">
              <div className="bg-[#000814] rounded-[2.5rem] p-10 relative overflow-hidden flex flex-col items-center text-center shadow-2xl min-h-[400px] justify-center">
                 <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_#0047FF22,_transparent)] opacity-50"></div>
                 <div className="relative mb-8">
                    {(isLive || isConnecting) && <div className="voice-ring"></div>}
                    <button 
                        onClick={startVoice} 
                        className={`w-28 h-28 rounded-full flex items-center justify-center border-4 transition-all duration-700 relative z-10 ${isLive ? 'bg-nevada-blue border-white shadow-[0_0_50px_rgba(0,71,255,0.8)]' : isConnecting ? 'bg-orange-500 border-white' : 'bg-[#1a1a1a] border-gray-800'}`}
                    >
                       <i className={`fas ${isConnecting ? 'fa-spinner fa-spin' : 'fa-microphone'} text-4xl ${isLive || isConnecting ? 'text-white' : 'text-gray-600'}`}></i>
                    </button>
                 </div>
                 <h2 className="text-white font-serif text-3xl mb-3 leading-tight italic">
                    {isConnecting ? 'Conectando...' : '¿Qué le apetece?'}
                 </h2>
                 <p className="text-blue-400 text-[10px] font-black uppercase tracking-widest mb-10">
                    {isLive ? 'Nevada le está escuchando' : 'Pulse el botón para activar'}
                 </p>
                 
                 <button 
                  onClick={startVoice}
                  className={`relative z-10 px-10 py-5 rounded-2xl font-black text-[11px] tracking-[0.2em] uppercase transition-all shadow-2xl border-2 ${isLive ? 'bg-red-600 border-red-500 text-white active:bg-red-700' : 'bg-white border-white text-black active:scale-95'}`}
                 >
                   {isLive ? 'APAGAR ASISTENTE' : 'ENCENDER ASISTENTE'}
                 </button>
              </div>
              <div className="bg-white rounded-[2.5rem] border-2 border-gray-50 shadow-2xl overflow-hidden flex flex-col">
                 <div className="p-6 bg-gray-50 flex justify-between items-center border-b border-gray-100"><h3 className="font-serif font-bold text-xl">Su Comanda</h3>{cart.length > 0 && <span className="text-[10px] font-black text-nevada-blue uppercase tracking-widest">{cart.length} Platos</span>}</div>
                 <div className="p-6">
                    {cart.length === 0 ? (
                      <div className="py-12 flex flex-col items-center justify-center text-center opacity-20"><NevadaLogo className="w-32 mb-4 opacity-50 grayscale" /><p className="text-[10px] font-black uppercase tracking-widest">Cesta Vacía</p></div>
                    ) : (
                      <div className="space-y-6">
                         {cart.map((item, idx) => (
                           <div key={idx} className="flex items-center justify-between animate-slide-up">
                              <div className="flex items-center gap-4">
                                 <div className="relative">
                                    <img src={item.menuItem.image} className="w-12 h-12 rounded-xl object-cover shadow-md" alt={item.menuItem.name} />
                                    <span className="absolute -top-1.5 -right-1.5 bg-black text-white text-[9px] font-bold w-5 h-5 flex items-center justify-center rounded-md">{item.quantity}</span>
                                 </div>
                                 <div><h4 className="text-xs font-bold mb-0.5">{item.menuItem.name}</h4><span className="text-[10px] font-medium text-nevada-blue">{(item.menuItem.price * item.quantity).toFixed(2)}€</span></div>
                              </div>
                              <button onClick={() => setCart(prev => prev.filter((_,i)=>i!==idx))} className="text-gray-300"><i className="fas fa-times-circle text-lg"></i></button>
                           </div>
                         ))}
                         <div className="pt-6 border-t-2 border-gray-50 flex items-center justify-between">
                            <span className="text-3xl font-black tracking-tighter">{cart.reduce((a,c)=>a+c.menuItem.price*c.quantity,0).toFixed(2)}€</span>
                            <button onClick={confirmOrder} className="bg-black text-white px-8 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all shadow-xl">Confirmar</button>
                         </div>
                      </div>
                    )}
                 </div>
              </div>
           </div>
         ) : (
           <div className="animate-fade-in space-y-8">
              <div className="flex gap-2 overflow-x-auto no-scrollbar py-2">
                 {CATEGORIES.map(c => (
                   <button key={c} onClick={() => setActiveCategory(c)} className={`px-5 py-2.5 rounded-full text-[9px] font-black uppercase tracking-widest border-2 transition-all ${activeCategory === c ? 'bg-black text-white border-black shadow-lg' : 'bg-white text-gray-400 border-gray-100'}`}>{c}</button>
                 ))}
              </div>
              <div className="grid grid-cols-1 gap-4">
                 {MENU_ITEMS.filter(i => activeCategory === 'Todos' || i.category === activeCategory).map(item => (
                   <div key={item.id} className="bg-white border-2 border-gray-50 p-4 rounded-3xl flex items-center gap-4 shadow-sm active:scale-[0.98] transition-all">
                      <img src={item.image} className="w-16 h-16 rounded-2xl object-cover shadow-lg" alt={item.name} />
                      <div className="flex-1">
                         <h3 className="text-xs font-black text-black mb-0.5">{item.name}</h3>
                         <p className="text-[9px] text-gray-400 line-clamp-1 mb-2 italic">{item.description}</p>
                         <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-nevada-blue">{item.price.toFixed(2)}€</span>
                            <button onClick={() => addItem(item)} className="w-9 h-9 rounded-xl bg-gray-50 flex items-center justify-center text-black border border-gray-100 hover:bg-black hover:text-white transition-all"><i className="fas fa-plus text-[10px]"></i></button>
                         </div>
                      </div>
                   </div>
                 ))}
              </div>
           </div>
         )}
      </main>
    </div>
  );
}
