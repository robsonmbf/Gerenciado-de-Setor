import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, collection, onSnapshot, addDoc, updateDoc, doc, query, where, getDocs } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// Variáveis globais Firebase e Dados
let db;
let auth;
let userId = null;
let appId;

// Data collections (populadas via onSnapshot - NUNCA acesse o localStorage aqui)
let visits = [];
let programsExpiry = [];
let programsProduced = []; 

// Referências Firestore
let visitsRef;
let expiryRef;
let controlRef;

// --- FUNÇÕES GLOBAIS (Chamadas diretamente pelo onclick no HTML) ---

/**
 * Função global para preparar e imprimir o relatório.
 * @param {string} type Tipo de relatório a ser gerado.
 */
window.prepareAndPrintReport = function(type) {
    let textContent, htmlContent, title;

    switch (type) {
        case 'DailySummary':
            ({ text: textContent, html: htmlContent, title: title } = generateDailySummary(false));
            break;
        case 'VisitDaily':
            ({ text: textContent, html: htmlContent, title: title } = generateVisitReport('daily', false));
            break;
        case 'VisitWeekly':
            ({ text: textContent, html: htmlContent, title: title } = generateVisitReport('weekly', false));
            break;
        case 'VisitMonthly':
            ({ text: textContent, html: htmlContent, title: title } = generateVisitReport('monthly', false));
            break;
        case 'ExpiryWeekly':
            ({ text: textContent, html: htmlContent, title: title } = generateExpiryReport('weekly', false));
            break;
        case 'ExpiryMonthly':
            ({ text: textContent, html: htmlContent, title: title } = generateExpiryReport('monthly', false));
            break;
        case 'ControlWeekly':
            ({ text: textContent, html: htmlContent, title: title } = generateProductivityReport('weekly', false));
            break;
        case 'ControlMonthly':
            ({ text: textContent, html: htmlContent, title: title } = generateProductivityReport('monthly', false));
            break;
        default:
            showNotification('Tipo de relatório desconhecido.', 'error');
            return;
    }

    displayReport(textContent, htmlContent, title);
    
    setTimeout(() => {
        window.print();
        showNotification('Caixa de diálogo de impressão aberta. Selecione "Salvar como PDF" no destino.', 'info');
    }, 100);
}

/**
 * Função global para copiar para a área de transferência.
 * @param {string} elementId ID do elemento a ser copiado.
 */
window.copyToClipboard = function(elementId) {
    copyToClipboard(elementId);
}

/**
 * Função global para buscar programa por empresa (chamada pelo HTML).
 */
window.searchProgramByCompany = function() {
    searchProgramByCompany();
}

/**
 * Função global para filtrar visitas por técnico (chamada pelo HTML).
 */
window.filterVisitsByTech = function(technicianName) {
    filterVisitsByTech(technicianName);
}

/**
 * Função global para verificar vencimentos (chamada pelo HTML).
 */
window.checkExpiry = function(shouldAlert) {
    checkExpiry(shouldAlert);
}

/**
 * Função global para marcar visita como realizada.
 * @param {string} id ID do documento.
 * @param {string} companyName Nome da empresa para notificação.
 */
window.markVisitAsCompleted = async function(id, companyName) {
    if (!db || !appId) return;
    
    const visitDocRef = doc(db, `artifacts/${appId}/public/data/visits`, id);
    
    try {
        await updateDoc(visitDocRef, { status: 'Realizada' });
        showNotification(`Visita de ${companyName} marcada como Realizada (Online).`, 'success');
    } catch (error) {
        console.error("Erro ao atualizar visita:", error);
        showNotification('Falha ao atualizar status da visita. Verifique sua conexão.', 'error');
    }
}


// --- FUNÇÕES DE UTENSÍLIOS (Internas) ---

/**
 * Exibe uma notificação temporária na tela (simulando confirmação ou alerta).
 */
function showNotification(message, type = 'info') {
    const area = document.getElementById('notification-area');
    const colorMap = {
        success: 'bg-green-100 border-green-500 text-green-700',
        warning: 'bg-yellow-100 border-yellow-500 text-yellow-700',
        error: 'bg-red-100 border-red-500 text-red-700',
        info: 'bg-indigo-100 border-indigo-500 text-indigo-700'
    };

    const alertDiv = document.createElement('div');
    alertDiv.className = `p-4 border-l-4 ${colorMap[type]} rounded-r-md mt-2 shadow-lg transition transform ease-out duration-300 translate-x-full opacity-0`;
    alertDiv.innerHTML = `<p class="font-medium">${message}</p>`;

    area.appendChild(alertDiv);

    // Animação de entrada
    setTimeout(() => {
        alertDiv.classList.remove('translate-x-full', 'opacity-0');
        alertDiv.classList.add('translate-x-0', 'opacity-100');
    }, 10);

    // Animação de saída e remoção
    setTimeout(() => {
        alertDiv.classList.remove('translate-x-0', 'opacity-100');
        alertDiv.classList.add('translate-x-full', 'opacity-0');
        setTimeout(() => alertDiv.remove(), 500);
    }, 5000);
}

/**
 * Copia o conteúdo de um elemento para a área de transferência.
 */
function copyToClipboard(elementId) {
    const content = document.getElementById(elementId).innerText;
    try {
        const tempTextArea = document.createElement("textarea");
        tempTextArea.value = content;
        document.body.appendChild(tempTextArea);
        tempTextArea.select();
        document.execCommand('copy');
        document.body.removeChild(tempTextArea);
        showNotification("Relatório copiado para a área de transferência!", 'success');
    } catch (err) {
        console.error('Falha ao copiar:', err);
        showNotification("Erro ao copiar. Use Ctrl+C para copiar o conteúdo do relatório.", 'error');
    }
}

/**
 * Formata datas para exibição.
 */
function formatDate(dateString) {
    if (!dateString) return '';
    // Adiciona T00:00:00 para garantir que a data seja interpretada em UTC 
    // e evitar problemas de fuso horário.
    return new Date(dateString + 'T00:00:00').toLocaleDateString('pt-BR');
}

/**
 * Exibe o conteúdo formatado do relatório na seção de output (texto) 
 * e prepara a área de impressão.
 */
function displayReport(textContent, htmlContent, title) {
    document.getElementById('report-title').textContent = title.replace(/\s/g, '_') + '.txt (Simulado)';
    document.getElementById('report-content').textContent = textContent;
    document.getElementById('report-output-container').classList.remove('hidden');

    const printableArea = document.getElementById('printable-report-content');
    printableArea.innerHTML = `
        <div class="print-header">
            <h1 style="font-size: 16pt; font-weight: bold;">TecnoGestor - ${title.toUpperCase()}</h1>
            <p style="font-size: 10pt;">Gerado em: ${new Date().toLocaleString('pt-BR')}</p>
        </div>
        ${htmlContent}
    `;
}

// --- FIREBASE INITIALIZATION AND AUTH ---
function initFirebase() {
    try {
        // 1. Acesso às variáveis globais
        appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
        const firebaseConfigRaw = typeof __firebase_config !== 'undefined' ? __firebase_config : '{}';
        const firebaseConfig = JSON.parse(firebaseConfigRaw);
        const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

        // TENTA inicializar o Firebase. O status final será definido pelo onAuthStateChanged.
        if (Object.keys(firebaseConfig).length === 0 || !firebaseConfig.apiKey) {
            console.warn('TecnoGestor: Tentativa de inicializar o Firebase. Status ONLINE dependente de credenciais do ambiente.');
        }

        // 2. Inicialização (SEMPRE tenta)
        const app = initializeApp(firebaseConfig);
        auth = getAuth(app);
        db = getFirestore(app);

        // 3. Autenticação
        onAuthStateChanged(auth, async (user) => {
            if (user) {
                userId = user.uid;
                document.getElementById('connection-status').textContent = 'ONLINE (Sincronizado)';
                document.getElementById('connection-status').classList.remove('text-red-500');
                document.getElementById('connection-status').classList.add('text-green-600');
                showNotification(`Autenticado com sucesso. ID de Usuário: ${userId}.`, 'success');
                setupFirestoreListeners();
            } else {
                try {
                    if (initialAuthToken) {
                        await signInWithCustomToken(auth, initialAuthToken);
                    } else {
                        await signInAnonymously(auth);
                    }
                } catch (e) {
                    console.error("Erro na autenticação:", e);
                    document.getElementById('connection-status').textContent = 'OFFLINE (Falha na Autenticação)';
                    showNotification('Falha na autenticação. Recarregue a página ou verifique as credenciais.', 'error');
                    // Tenta configurar os listeners mesmo com autenticação anônima forçada
                    setupFirestoreListeners();
                }
            }
        });

    } catch (e) {
        console.error("Erro fatal na inicialização do Firebase:", e);
        document.getElementById('connection-status').textContent = 'ERRO FATAL';
        showNotification("Erro fatal na inicialização do Firebase.", 'error');
    }
}

// --- FIRESTORE LISTENERS ---
function setupFirestoreListeners() {
    if (!db || !appId) return;

    // Usando coleções públicas para monitoramento de equipe/aplicativo
    const basePath = `artifacts/${appId}/public/data`;
    
    visitsRef = collection(db, `${basePath}/visits`);
    expiryRef = collection(db, `${basePath}/programs-expiry`);
    controlRef = collection(db, `${basePath}/documents-control`);

    // 1. Visitas (Real-time)
    onSnapshot(visitsRef, (snapshot) => {
        visits = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        updateVisitsList();
        updateTechFilterOptions();
        console.log("Visitas sincronizadas.");
    }, (error) => {
        console.error("Erro ao sincronizar visitas:", error);
        showNotification("Erro de sincronização: Agenda de Visitas.", 'error');
    });

    // 2. Vencimento de Programas (Real-time)
    onSnapshot(expiryRef, (snapshot) => {
        programsExpiry = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        checkExpiry(false); // Atualiza status e chama updateExpiryStatusList internamente
        console.log("Programas de Vencimento sincronizados.");
    }, (error) => {
        console.error("Erro ao sincronizar vencimentos:", error);
        showNotification("Erro de sincronização: Vencimentos de Programas.", 'error');
    });
    
    // 3. Controle de Documentos (Real-time)
    onSnapshot(controlRef, (snapshot) => {
        programsProduced = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        updateDocumentControlList();
        console.log("Controle de Documentos sincronizado.");
    }, (error) => {
        console.error("Erro ao sincronizar controle de documentos:", error);
        showNotification("Erro de sincronização: Controle de Documentos.", 'error');
    });
    
    // Alerta inicial de vencimento após a primeira sincronização (delay para garantir que os dados chegaram)
    setTimeout(() => checkExpiry(true), 2000);
}


// --- 1. Agenda de Visitas (Firestore) ---

document.getElementById('visit-form').addEventListener('submit', async function(e) {
    e.preventDefault();
    
    if (!visitsRef) { 
        showNotification('Erro: Conexão com o banco de dados pendente. Tente recarregar.', 'error'); 
        return; 
    }
    
    const companyName = document.getElementById('visit-company').value.trim();
    const taxId = document.getElementById('visit-tax-id').value.trim() || 'N/A';
    const technician = document.getElementById('visit-tech').value.trim();
    const date = document.getElementById('visit-date').value;
    const time = document.getElementById('visit-time').value;
    const location = document.getElementById('visit-location').value.trim();
    const description = document.getElementById('visit-description').value.trim();

    showNotification(`Confirme: visita ${companyName}, técnico ${technician}. Agendando online...`, 'info');

    const newVisit = {
        companyName,
        taxId,
        technician,
        date,
        time,
        location,
        description,
        status: 'Pendente',
        createdAt: new Date().toISOString()
    };
    
    try {
        await addDoc(visitsRef, newVisit);
        showNotification(`Visita agendada para ${companyName} (Online).`, 'success');
        document.getElementById('visit-form').reset();
    } catch (error) {
        console.error("Erro ao agendar visita:", error);
        showNotification('Falha ao agendar visita (Firestore). Verifique sua conexão.', 'error');
    }
});

/**
 * Atualiza a lista de visitas pendentes na interface.
 */
function updateVisitsList() {
    const listElement = document.getElementById('visits-list');
    listElement.innerHTML = '';

    const pendingVisits = visits
        .filter(v => v.status === 'Pendente')
        .sort((a, b) => new Date(`${a.date} ${a.time}`) - new Date(`${b.date} ${b.time}`));

    if (pendingVisits.length === 0) {
        listElement.innerHTML = '<p class="text-gray-500 italic">Nenhuma visita pendente.</p>';
        return;
    }

    pendingVisits.forEach(v => {
        const item = document.createElement('div');
        item.className = 'p-3 bg-white border border-indigo-200 rounded-lg flex justify-between items-center transition duration-150 hover:bg-indigo-50';
        item.innerHTML = `
            <div>
                <p class="font-semibold text-indigo-700">${v.companyName} (${v.technician})</p>
                <p class="text-xs text-gray-400">ID: ${v.taxId}</p>
                <p class="text-sm text-gray-600">${formatDate(v.date)} às ${v.time} - ${v.location}</p>
            </div>
            <button onclick="markVisitAsCompleted('${v.id}', '${v.companyName}')" title="Marcar como Realizada" class="text-green-500 hover:text-green-700 transition duration-150 p-2 rounded-full hover:bg-white">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            </button>
        `;
        listElement.appendChild(item);
    });
}

/**
 * Atualiza as opções do filtro de técnicos.
 */
function updateTechFilterOptions() {
    const select = document.getElementById('visit-filter-tech');
    select.innerHTML = '<option value="">Filtrar por Técnico</option>';
    const uniqueTechs = [...new Set(visits.map(v => v.technician))].sort();
    uniqueTechs.forEach(tech => {
        const option = document.createElement('option');
        option.value = tech;
        option.textContent = tech;
        select.appendChild(option);
    });
}

/**
 * Filtra e exibe o relatório de visitas por técnico.
 */
function filterVisitsByTech(technicianName) {
    if (!technicianName) {
        document.getElementById('report-output-container').classList.add('hidden');
        return;
    }
    
    const { text: reportContent, html: htmlContent, title } = generateVisitReport('tech', false, technicianName);
    displayReport(reportContent, htmlContent, title);
}

/**
 * Gera relatórios de visitas (diário, semanal, mensal) ou por técnico.
 */
function generateVisitReport(period, shouldNotify = true, technicianName = null) {
    const now = new Date();
    let startDate = new Date(0);
    let title;
    let filterFunction = () => true;

    if (period === 'tech') {
        filterFunction = v => v.technician === technicianName;
        title = `Relatório de Visitas - Técnico ${technicianName.toUpperCase()}`;
    } else {
        switch (period) {
            case 'daily':
                startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                title = 'Relatório Diário de Visitas';
                break;
            case 'weekly':
                startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
                title = 'Relatório Semanal de Visitas';
                break;
            case 'monthly':
                startDate = new Date(now.getFullYear(), now.getMonth(), 1);
                title = 'Relatório Mensal de Visitas';
                break;
        }
        startDate.setHours(0, 0, 0, 0);
        filterFunction = v => new Date(v.date) >= startDate;
    }

    const filteredVisits = visits.filter(filterFunction).sort((a, b) => new Date(`${a.date} ${a.time}`) - new Date(`${b.date} ${b.time}`));
    
    const completed = filteredVisits.filter(v => v.status === 'Realizada').length;
    const pending = filteredVisits.filter(v => v.status === 'Pendente').length;
    
    let textContent = `${title.toUpperCase()}\n\n`;
    textContent += `RESUMO:\n`;
    textContent += `- Total de Visitas Registradas: ${filteredVisits.length}\n`;
    textContent += `- Realizadas: ${completed}\n`;
    textContent += `- Pendentes: ${pending}\n\n`;
    textContent += `DETALHES:\n`;

    let htmlContent = `<h3>${title}</h3>`;
    htmlContent += `<div class="resumo-box">Total: ${filteredVisits.length} | Realizadas: ${completed} | Pendentes: ${pending}</div>`;
    
    htmlContent += `<table class="print-table">
        <thead>
            <tr>
                <th>STATUS</th>
                <th>EMPRESA</th>
                <th>CNPJ/CPF</th>
                <th>TÉCNICO</th>
                <th>DATA/HORA</th>
                <th>DESCRIÇÃO</th>
            </tr>
        </thead>
        <tbody>`;

    filteredVisits.forEach(v => {
        textContent += `--------------------------------------------------\n`;
        textContent += `STATUS: ${v.status}\nEmpresa: ${v.companyName} (ID: ${v.taxId})\nTécnico: ${v.technician}\nData/Hora: ${formatDate(v.date)} às ${v.time}\nDescrição: ${v.description}\n`;
        
        htmlContent += `<tr>
            <td>${v.status}</td>
            <td>${v.companyName}</td>
            <td>${v.taxId}</td>
            <td>${v.technician}</td>
            <td>${formatDate(v.date)} ${v.time}</td>
            <td>${v.description.substring(0, 50)}...</td>
        </tr>`;
    });
    
    htmlContent += `</tbody></table>`;
    
    if (shouldNotify) {
        showNotification(`Relatório de Visitas (${period}) pronto para exportação em PDF.`, 'info');
    }

    return { text: textContent, html: htmlContent, title: title };
}

// --- 2. Vencimento de Programas (Firestore) ---

document.getElementById('expiry-form').addEventListener('submit', async function(e) {
    e.preventDefault();
    
    if (!expiryRef) { showNotification('Erro: Conexão com o banco de dados pendente.', 'error'); return; }

    const name = document.getElementById('prog-name').value.trim();
    const companyName = document.getElementById('prog-company').value.trim();
    const taxId = document.getElementById('prog-tax-id').value.trim() || 'N/A';
    const expiryDate = document.getElementById('prog-expiry').value;
    
    showNotification(`Confirme o registro: Programa ${name} para ${companyName}. Salvando online...`, 'info');

    const newProgram = {
        programName: name,
        companyName,
        taxId,
        expiryDate: expiryDate,
        status: 'Vigente', // Status inicial será atualizado pelo checkExpiry
        createdAt: new Date().toISOString()
    };
    
    try {
        await addDoc(expiryRef, newProgram);
        showNotification(`Programa ${name} registrado online.`, 'success');
        document.getElementById('expiry-form').reset();
    } catch (error) {
        console.error("Erro ao registrar programa:", error);
        showNotification('Falha ao registrar programa (Firestore). Verifique sua conexão.', 'error');
    }
});

/**
 * Função para buscar programas por nome da empresa ou CNPJ/CPF.
 */
function searchProgramByCompany() {
    checkExpiry(false);
    const searchTerm = document.getElementById('search-company-input').value.trim().toLowerCase();
    const resultsDiv = document.getElementById('search-results');
    resultsDiv.innerHTML = '';
    
    if (!searchTerm) {
        resultsDiv.innerHTML = '<p class="text-gray-500 italic">Digite o nome ou CNPJ/CPF da empresa para buscar.</p>';
        return;
    }

    const foundPrograms = programsExpiry.filter(p => 
        p.companyName.toLowerCase().includes(searchTerm) || 
        p.taxId.toLowerCase().includes(searchTerm)
    ).sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

    if (foundPrograms.length === 0) {
        resultsDiv.innerHTML = `<p class="text-red-600 font-medium">Nenhum programa encontrado para "${searchTerm.toUpperCase()}".</p>`;
        showNotification(`Nenhum programa encontrado para "${searchTerm}".`, 'warning');
        return;
    }
    
    let textContent = `CONSULTA RÁPIDA DE VENCIMENTO - EMPRESA: ${searchTerm.toUpperCase()}\n\n`;
    let htmlContent = `<h3>Consulta Rápida de Vencimento</h3><div class="resumo-box">Termo de Busca: ${searchTerm.toUpperCase()} | Resultados: ${foundPrograms.length}</div>`;
    
    htmlContent += `<table class="print-table">
        <thead>
            <tr>
                <th>STATUS</th>
                <th>PROGRAMA</th>
                <th>EMPRESA</th>
                <th>CNPJ/CPF</th>
                <th>VENCIMENTO</th>
            </tr>
        </thead>
        <tbody>`;

    foundPrograms.forEach(p => {
        let colorClass = 'bg-gray-100 border-gray-300';
        if (p.status === 'Vencido') colorClass = 'bg-red-100 border-red-300';
        else if (p.status === 'Próximo do Vencimento') colorClass = 'bg-yellow-100 border-yellow-300';
        else if (p.status === 'Vigente') colorClass = 'bg-green-100 border-green-300';
        
        const item = document.createElement('div');
        item.className = `p-3 rounded-lg border ${colorClass} transition duration-150 hover:shadow-md`;
        item.innerHTML = `
            <p class="font-bold text-gray-800">${p.programName}</p>
            <p class="text-xs text-gray-700">ID: ${p.taxId}</p>
            <p class="text-sm mt-1">Status: <span class="font-semibold">${p.status.toUpperCase()}</span></p>
            <p class="text-sm">Vencimento: ${formatDate(p.expiryDate)}</p>
        `;
        resultsDiv.appendChild(item);
        
        textContent += `--------------------------------------------------\nSTATUS: ${p.status}\nPrograma: ${p.programName}\nEmpresa: ${p.companyName} (ID: ${p.taxId})\nVencimento: ${formatDate(p.expiryDate)}\n`;
        
        htmlContent += `<tr>
            <td>${p.status.toUpperCase()}</td>
            <td>${p.programName}</td>
            <td>${p.companyName}</td>
            <td>${p.taxId}</td>
            <td>${formatDate(p.expiryDate)}</td>
        </tr>`;
    });
    
    htmlContent += `</tbody></table>`;
    
    showNotification(`${foundPrograms.length} programas encontrados para "${searchTerm.toUpperCase()}".`, 'success');
    
    displayReport(textContent, htmlContent, `Consulta Rápida - ${searchTerm}`);
}

/**
 * Verifica o status de vencimento dos programas e gera alertas.
 */
function checkExpiry(shouldAlert) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const oneWeek = 7 * 24 * 60 * 60 * 1000;
    let alertCount = 0;
    
    programsExpiry.forEach(p => {
        const expiry = new Date(p.expiryDate + 'T00:00:00');
        const diffTime = expiry.getTime() - today.getTime();

        if (diffTime < 0) {
            p.status = 'Vencido';
            if (shouldAlert) {
                showNotification(`ALERTA: Programa **${p.programName}** da empresa ${p.companyName} está VENCIDO!`, 'error');
                alertCount++;
            }
        } else if (diffTime <= oneWeek) {
            p.status = 'Próximo do Vencimento';
            if (shouldAlert) {
                showNotification(`Lembrete: Programa **${p.programName}** vence em ${formatDate(p.expiryDate)} (Próximo do Vencimento).`, 'warning');
                alertCount++;
            }
        } else {
            p.status = 'Vigente';
        }
    });
    
    if (shouldAlert && alertCount === 0) {
        showNotification("Nenhum programa próximo do vencimento ou vencido nesta semana.", 'info');
    }

    updateExpiryStatusList();
}

/**
 * Atualiza a lista de status de vencimento na interface.
 */
function updateExpiryStatusList() {
    const listElement = document.getElementById('expiry-status-list');
    listElement.innerHTML = '';
    
    programsExpiry.sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

    if (programsExpiry.length === 0) {
        listElement.innerHTML = '<p class="text-gray-500 italic">Nenhum programa registrado.</p>';
        return;
    }

    programsExpiry.forEach(p => {
        let colorClass = 'bg-gray-100 text-gray-700';
        if (p.status === 'Vencido') colorClass = 'bg-red-100 text-red-700 font-bold';
        else if (p.status === 'Próximo do Vencimento') colorClass = 'bg-yellow-100 text-yellow-700 font-semibold';
        else if (p.status === 'Vigente') colorClass = 'bg-green-100 text-green-700';

        const item = document.createElement('div');
        item.className = `p-3 rounded-lg border ${colorClass} transition duration-150 hover:shadow-md`;
        item.innerHTML = `
            <p class="font-semibold">${p.programName} (${p.companyName})</p>
            <p class="text-xs text-gray-400">ID: ${p.taxId}</p>
            <p class="text-sm">Vence: ${formatDate(p.expiryDate)}</p>
            <p class="text-xs mt-1">Status: ${p.status}</p>
        `;
        listElement.appendChild(item);
    });
}

/**
 * Gera relatórios de vencimento (Semanal, Mensal).
 */
function generateExpiryReport(period, shouldNotify = true) {
    checkExpiry(false); 
    const now = new Date();
    let startDate;
    let title;

    switch (period) {
        case 'weekly':
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
            title = 'Relatório Semanal de Vencimento de Programas';
            break;
        case 'monthly':
            startDate = new Date(now.getFullYear(), now.getMonth(), 1);
            title = 'Relatório Mensal de Vencimento de Programas';
            break;
        default:
            return { text: '', html: '', title: '' };
    }

    startDate.setHours(0, 0, 0, 0);
    const reportPrograms = programsExpiry.sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

    const vencidos = reportPrograms.filter(p => p.status === 'Vencido').length;
    const proximos = reportPrograms.filter(p => p.status === 'Próximo do Vencimento').length;
    const vigentes = reportPrograms.filter(p => p.status === 'Vigente').length;

    let textContent = `${title.toUpperCase()}\n\n`;
    textContent += `PERÍODO DE REFERÊNCIA: Desde ${formatDate(startDate.toISOString().split('T')[0])}\n\n`;
    textContent += `RESUMO CONSOLIDADO: Total: ${reportPrograms.length} | Vencidos: ${vencidos} | Próximos: ${proximos}\n\n`;
    
    let htmlContent = `<h3>${title}</h3>`;
    htmlContent += `<div class="resumo-box">Total: ${reportPrograms.length} | Vencidos: ${vencidos} | Próximos do Vencimento (7 dias): ${proximos} | Vigentes: ${vigentes}</div>`;

    htmlContent += `<h4>Detalhes dos Programas</h4>`;
    htmlContent += `<table class="print-table">
        <thead>
            <tr>
                <th>STATUS</th>
                <th>PROGRAMA</th>
                <th>EMPRESA</th>
                <th>CNPJ/CPF</th>
                <th>VENCIMENTO</th>
                <th>SUGESTÃO DE AÇÃO</th>
            </tr>
        </thead>
        <tbody>`;

    reportPrograms.forEach(p => {
        const action = p.status === 'Vencido' ? 'URGENTE (Renovação/Contato)' : p.status === 'Próximo do Vencimento' ? 'PENDENTE (Preparar Renovação)' : 'Monitoramento';
        
        textContent += `--------------------------------------------------\nSTATUS: ${p.status}\nPrograma: ${p.programName}\nEmpresa: ${p.companyName} (ID: ${p.taxId})\nVencimento: ${formatDate(p.expiryDate)}\nSugestão: ${action}\n`;
        
        htmlContent += `<tr>
            <td>${p.status.toUpperCase()}</td>
            <td>${p.programName}</td>
            <td>${p.companyName}</td>
            <td>${p.taxId}</td>
            <td>${formatDate(p.expiryDate)}</td>
            <td>${action}</td>
        </tr>`;
    });
    
    htmlContent += `</tbody></table>`;
    
    if (shouldNotify) {
        showNotification(`${title} pronto para exportação em PDF.`, 'success');
    }
    return { text: textContent, html: htmlContent, title: title };
}

// --- 3. Controle de Documentos Técnicos (Firestore) ---

document.getElementById('produced-form').addEventListener('submit', async function(e) {
    e.preventDefault();
    
    if (!controlRef) { showNotification('Erro: Conexão com o banco de dados pendente.', 'error'); return; }

    const programName = document.getElementById('produced-program-name').value.trim();
    const companyName = document.getElementById('produced-company').value.trim();
    const taxId = document.getElementById('produced-tax-id').value.trim() || 'N/A';
    const technician = document.getElementById('produced-tech').value.trim();
    const deliveryDate = document.getElementById('produced-date').value; 
    const status = document.getElementById('produced-status').value;
    
    showNotification(`Confirme: Doc. ${programName} (Empresa: ${companyName}). Novo Status: ${status}. Salvando online...`, 'info');

    const newProduced = {
        programName,
        companyName,
        taxId,
        technician,
        deliveryDate,
        status,
        updatedAt: new Date().toISOString()
    };
    
    try {
        // Para simplificar, estamos sempre adicionando um novo registro de status.
        await addDoc(controlRef, newProduced);
        showNotification(`Status do documento (${programName}) atualizado para ${status} (Online).`, 'success');
        document.getElementById('produced-form').reset();
    } catch (error) {
        console.error("Erro ao registrar documento:", error);
        showNotification('Falha ao registrar documento (Firestore). Verifique sua conexão.', 'error');
    }
});

/**
 * Atualiza a lista de documentos em andamento na interface.
 */
function updateDocumentControlList() {
    const listElement = document.getElementById('productivity-summary');
    listElement.innerHTML = '';

    const activeDocuments = programsProduced
        .filter(p => p.status !== 'CONCLUÍDO')
        // Cria um mapa para pegar apenas o status MAIS RECENTE por programa/empresa
        .reduce((map, doc) => {
            const key = `${doc.programName}-${doc.companyName}`;
            const currentDoc = map.get(key);
            if (!currentDoc || new Date(doc.updatedAt) > new Date(currentDoc.updatedAt)) {
                map.set(key, doc);
            }
            return map;
        }, new Map());

    const activeDocumentsArray = Array.from(activeDocuments.values())
        .sort((a, b) => {
            // Prioriza pendentes/aguardando no topo
            const isPendingA = a.status.includes('PENDENTE') || a.status.includes('AGUARDANDO');
            const isPendingB = b.status.includes('PENDENTE') || b.status.includes('AGUARDANDO');
            if (isPendingA && !isPendingB) return -1;
            if (!isPendingA && isPendingB) return 1;
            return new Date(b.updatedAt) - new Date(a.updatedAt); // Ordena pela atualização mais recente
        });

    if (activeDocumentsArray.length === 0) {
        listElement.innerHTML = '<p class="text-gray-500 italic">Nenhum documento em andamento.</p>';
        return;
    }

    activeDocumentsArray.forEach(p => {
        let colorClass = 'bg-blue-100 text-blue-700';
        if (p.status === 'EM ELABORAÇÃO' || p.status === 'EM ANÁLISE INTERNA') colorClass = 'bg-indigo-100 text-indigo-700';
        else if (p.status.includes('PENDENTE') || p.status.includes('AGUARDANDO')) colorClass = 'bg-red-100 text-red-700 font-semibold';
        
        const item = document.createElement('div');
        item.className = `p-3 rounded-lg border ${colorClass} transition duration-150 hover:shadow-md`;
        item.innerHTML = `
            <p class="font-semibold">${p.programName} (${p.companyName})</p>
            <p class="text-xs text-gray-500">Téc: ${p.technician}</p>
            <p class="text-sm mt-1 font-bold">STATUS: ${p.status}</p>
            <p class="text-xs">Última Atualização: ${formatDate(p.deliveryDate)}</p>
        `;
        listElement.appendChild(item);
    });
}

/**
 * Gera relatórios de controle de documentos (Semanal, Mensal).
 */
function generateProductivityReport(period, shouldNotify = true) {
    const now = new Date();
    let startDate;
    let title;

    switch (period) {
        case 'weekly':
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
            title = 'Relatório Semanal de Controle de Documentos';
            break;
        case 'monthly':
            startDate = new Date(now.getFullYear(), now.getMonth(), 1);
            title = 'Relatório Mensal de Controle de Documentos';
            break;
        default:
            return { text: '', html: '', title: '' };
    }

    startDate.setHours(0, 0, 0, 0);

    // Filtra os status atualizados DENTRO do período
    const reportDocuments = programsProduced
        .filter(p => new Date(p.updatedAt) >= startDate)
        .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    
    const elaboracao = reportDocuments.filter(p => p.status === 'EM ELABORAÇÃO').length;
    const concluido = reportDocuments.filter(p => p.status === 'CONCLUÍDO').length;
    const pendenteInfo = reportDocuments.filter(p => p.status === 'PENDENTE (INFO EXTERNA)').length;
    const pendenteNegoc = reportDocuments.filter(p => p.status === 'PENDENTE (NEGOCIAÇÃO)').length;
    
    let textContent = `${title.toUpperCase()}\n\n`;
    textContent += `PERÍODO: Desde ${formatDate(startDate.toISOString().split('T')[0])}\n\n`;
    textContent += `RESUMO CONSOLIDADO: Total de Status Atualizados: ${reportDocuments.length} | Concluídos: ${concluido}\n`;
    textContent += `PENDÊNCIAS ATIVAS: Elaboração: ${elaboracao} | Pendente Info: ${pendenteInfo} | Pendente Negoc: ${pendenteNegoc}\n\n`;
    
    let htmlContent = `<h3>${title}</h3>`;
    htmlContent += `<div class="resumo-box">Total de Status Atualizados: ${reportDocuments.length} | Concluídos: ${concluido} | Em Elaboração: ${elaboracao} | Pendente Info: ${pendenteInfo} | Pendente Negoc: ${pendenteNegoc}</div>`;

    htmlContent += `<h4>Detalhes dos Registros (Últimos Status)</h4>`;
    htmlContent += `<table class="print-table">
        <thead>
            <tr>
                <th>STATUS</th>
                <th>DOCUMENTO</th>
                <th>EMPRESA</th>
                <th>CNPJ/CPF</th>
                <th>TÉCNICO</th>
                <th>DATA STATUS</th>
            </tr>
        </thead>
        <tbody>`;

    reportDocuments.forEach(p => {
        textContent += `--------------------------------------------------\nSTATUS: ${p.status}\nDocumento: ${p.programName}\nEmpresa: ${p.companyName} (ID: ${p.taxId})\nTécnico: ${p.technician}\nÚltima Data Status: ${formatDate(p.deliveryDate)}\n`;

        htmlContent += `<tr>
            <td>${p.status.toUpperCase()}</td>
            <td>${p.programName}</td>
            <td>${p.companyName}</td>
            <td>${p.taxId}</td>
            <td>${p.technician}</td>
            <td>${formatDate(p.deliveryDate)}</td>
        </tr>`;
    });

    htmlContent += `</tbody></table>`;

    const summaryText = textContent.split('\n').slice(6, 9).join('\n').trim();
    document.getElementById('productivity-summary').innerHTML = `<pre class="text-sm bg-gray-50 p-3 rounded-md">${summaryText}</pre>`;
    
    if (shouldNotify) {
        showNotification(`${title} pronto para exportação em PDF.`, 'success');
    }
    return { text: textContent, html: htmlContent, title: title };
}

// --- Resumo Diário Automático (End-of-Day) ---

/**
 * Gera o resumo consolidado ao final do dia.
 */
function generateDailySummary(shouldNotify = true) {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const title = `Resumo Diário Automático - ${formatDate(todayStr)}`;
    
    const upcomingVisits = visits
        .filter(v => v.status === 'Pendente' && v.date >= todayStr)
        .sort((a, b) => new Date(`${a.date} ${a.time}`) - new Date(`${b.date} ${b.time}`));
    
    let textContent = `${title.toUpperCase()}\n`;
    textContent += `--------------------------------------------------\n\n`;

    let htmlContent = `<h3>${title}</h3>`;
    
    textContent += `1. PRÓXIMAS VISITAS PENDENTES (${upcomingVisits.length} no total):\n`;
    htmlContent += `<h4>1. Próximas Visitas Pendentes (${upcomingVisits.length})</h4>`;
    
    if (upcomingVisits.length > 0) {
        htmlContent += `<table class="print-table">
            <thead><tr><th>Empresa</th><th>CNPJ/CPF</th><th>Técnico</th><th>Data/Hora</th></tr></thead><tbody>`;
        upcomingVisits.slice(0, 5).forEach(v => {
            textContent += ` - ${formatDate(v.date)} ${v.time}: ${v.companyName} (Téc: ${v.technician}, ID: ${v.taxId})\n`;
            htmlContent += `<tr><td>${v.companyName}</td><td>${v.taxId}</td><td>${v.technician}</td><td>${formatDate(v.date)} ${v.time}</td></tr>`;
        });
        htmlContent += `</tbody></table>`;
        if (upcomingVisits.length > 5) { textContent += ` ...e mais ${upcomingVisits.length - 5} visitas.\n`; }
    } else {
        textContent += ' - Nenhuma visita pendente futura registrada.\n';
        htmlContent += `<p>Nenhuma visita pendente futura registrada.</p>`;
    }
    textContent += `\n`;

    checkExpiry(false);
    const nearExpiryPrograms = programsExpiry
        .filter(p => p.status === 'Próximo do Vencimento' || p.status === 'Vencido')
        .sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

    textContent += `2. PROGRAMAS PRÓXIMOS/VENCIDOS (${nearExpiryPrograms.length} no total):\n`;
    htmlContent += `<h4>2. Programas Próximos/Vencidos (${nearExpiryPrograms.length})</h4>`;
    
    if (nearExpiryPrograms.length > 0) {
        htmlContent += `<table class="print-table">
            <thead><tr><th>STATUS</th><th>Programa</th><th>Empresa</th><th>Vence em</th><th>Ação Sugerida</th></tr></thead><tbody>`;
        nearExpiryPrograms.forEach(p => {
            const statusText = p.status === 'Vencido' ? 'VENCIDO' : 'PRÓX. VENC.';
            const suggestedAction = p.status === 'Vencido' ? 'Renovação Urgente/Contato Cliente.' : 'Preparar Renovação/Atualização.';
            textContent += ` - **${p.programName}** (Empresa: ${p.companyName}, ID: ${p.taxId}) - Vence em ${formatDate(p.expiryDate)} - [${statusText}]. Ação: ${suggestedAction}\n`;
            htmlContent += `<tr><td>${statusText}</td><td>${p.programName}</td><td>${p.companyName}</td><td>${formatDate(p.expiryDate)}</td><td>${suggestedAction}</td></tr>`;
        });
        htmlContent += `</tbody></table>`;
    } else {
        textContent += ' - Nenhum programa próximo ao vencimento ou vencido.\n';
        htmlContent += `<p>Nenhum programa próximo ao vencimento ou vencido.</p>`;
    }
    textContent += `\n`;

    const pendingDocuments = programsProduced.filter(p => p.status.includes('PENDENTE') || p.status.includes('AGUARDANDO'));
    
    textContent += `3. CONTROLE DE DOCUMENTOS (PENDÊNCIAS ATUAIS - ${pendingDocuments.length} no total):\n`;
    htmlContent += `<h4>3. Controle de Documentos (Pendências Atuais - ${pendingDocuments.length})</h4>`;
    
    if (pendingDocuments.length > 0) {
        htmlContent += `<table class="print-table">
            <thead><tr><th>Status</th><th>Documento</th><th>Empresa</th><th>Técnico</th><th>Data Status</th></tr></thead><tbody>`;
        pendingDocuments.forEach(p => {
            textContent += ` - [${p.status}] ${p.programName} (Empresa: ${p.companyName}, Téc: ${p.technician}). Último Status: ${formatDate(p.deliveryDate)}\n`;
            htmlContent += `<tr><td>${p.status}</td><td>${p.programName}</td><td>${p.companyName}</td><td>${p.technician}</td><td>${formatDate(p.deliveryDate)}</td></tr>`;
        });
        htmlContent += `</tbody></table>`;
    } else {
         textContent += ' - Nenhuma pendência crítica de documentos registrada.\n';
         htmlContent += `<p>Nenhuma pendência crítica de documentos registrada.</p>`;
    }

    if (shouldNotify) {
        showNotification(`Resumo Diário pronto para exportação em PDF.`, 'success');
    }

    return { text: textContent, html: htmlContent, title: title };
}

// Inicialização
initFirebase();
