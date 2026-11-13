// Guias offline do Modo Rua: curtos, do mais urgente ao menos, para ler em 30 segundos com o celular na mao.
// Orientacao geral de seguranca e Defesa Civil; nao substitui instrucao de autoridade local.
export const GUIAS = {
  apagao: {
    titulo: "Apagão",
    passos: [
      "Não é só onde você está quando energia e internet caem juntas na região: espere horas, não minutos.",
      "Economize bateria agora: brilho no mínimo, modo economia, feche aplicativos e use dados só para o essencial.",
      "Avise a família por SMS (gasta menos e costuma funcionar quando a internet cai).",
      "Sinais de trânsito apagados: cruzamento vira parada obrigatória. A pé, atravesse só com os carros parados.",
      "Saia de elevadores e metrô pelas saídas de emergência; não espere a energia voltar dentro deles.",
      "Antes de escurecer, vá para casa ou para um lugar conhecido e movimentado. Postos e hospitais costumam ter gerador.",
      "Em casa: desligue aparelhos da tomada (o retorno da energia pode queimá-los) e deixe uma lâmpada ligada para saber quando voltar.",
      "Rádio a pilha ou do carro (AM/FM) informa mesmo sem internet.",
    ],
  },
  transporte: {
    titulo: "Greve ou falta de transporte",
    passos: [
      "Decida cedo: quanto mais tarde, menos opções e menos luz. Veja abaixo quanto tempo falta para escurecer.",
      "Combine com alguém de confiança uma carona ou um ponto de encontro e mande sua posição por SMS.",
      "Táxi e aplicativo ficam caros e demorados: peça com antecedência e confira a placa antes de entrar.",
      "A pé, prefira avenidas iluminadas e movimentadas, mesmo que mais longas. Evite atalhos por lugares vazios.",
      "Se escurecer longe de casa, fique num lugar movimentado (posto 24 h, hospital, terminal com segurança) e peça busca.",
      "Celular guardado na rua; olhe o caminho antes de sair e use o fone só de um lado.",
    ],
  },
  anoitecer: {
    titulo: "Anoitecer longe de casa",
    passos: [
      "Compare o tempo a pé até em casa com o tempo até escurecer (acima). Se não der, mude o plano agora.",
      "Mande sua posição e o caminho que vai fazer para alguém, e combine avisar quando chegar.",
      "Ruas iluminadas e com comércio aberto; evite praças vazias, viadutos e terrenos baldios.",
      "Se sentir perigo, entre num estabelecimento aberto e peça ajuda. Polícia: 190.",
      "Use os pontos seguros da lista: posto 24 h, hospital, delegacia, estação.",
    ],
  },
  chuva: {
    titulo: "Chuva forte e alagamento",
    passos: [
      "Não atravesse rua ou passagem alagada, a pé ou de carro: 15 cm de água corrente derrubam uma pessoa.",
      "Fique longe de canais, córregos, encostas, árvores grandes e fios caídos.",
      "Abrigue-se num prédio firme e espere a chuva passar; ela costuma ser forte por pouco tempo.",
      "Raios: saia de áreas abertas e da beira da água; dentro de carro fechado é seguro.",
      "Defesa Civil: 199. Bombeiros: 193.",
    ],
  },
  calor: {
    titulo: "Calor",
    passos: [
      "Água aos poucos e sempre; evite álcool.",
      "Sombra e lugares com ar-condicionado (shopping, banco, igreja) entre 10 h e 16 h.",
      "Tontura, dor de cabeça forte, pele quente e seca ou confusão: procure atendimento (SAMU 192).",
    ],
  },
  sem_sinal: {
    titulo: "Sem internet ou bateria acabando",
    passos: [
      "Esta página funciona sem internet: casa, pontos seguros, pôr do sol e guias ficam no aparelho.",
      "SMS e ligação de emergência (190, 192, 193 e 112) costumam funcionar quando os dados móveis caem.",
      "Bateria baixa: anote num papel o endereço de casa e um telefone da família.",
      "Sem sinal nenhum: suba para um lugar mais alto ou aberto e tente de novo; mande SMS curto.",
      "Direção: o sol nasce a leste e se põe a oeste. A seta da casa usa a bússola do aparelho.",
    ],
  },
};

export const ORDEM = ["apagao", "transporte", "anoitecer", "chuva", "calor", "sem_sinal"];
