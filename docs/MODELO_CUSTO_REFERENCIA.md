# 📋 Modelo de Custo NUTRS — Referência para Geração Automática

## Origem
Planilha usada pela Melissa para enviar propostas comerciais a prospectos.
Arquivo original: `Modelo_de_Custo_para_IA.xlsx`

---

## Estrutura do XLSX

### Aba 1: "Custo" — Breakdown por Refeição

**Header:**
- Linha 1 (merged A1:E1): "Modelos de Custos"
- Linha 3 (merged A3:E3): "Custo Local - Valores Reais"
- Linha 4: Headers → Item | Serviço | Quantidade | Preço | Valor Total

**Itens do custo (coluna A = item, B = tipo serviço, E = valor/pessoa):**

| Linha | Item | Serviço | Valor Ref |
|-------|------|---------|-----------|
| 5 | Arroz | Livre | R$ 0,46 |
| 6 | Feijão | Livre | R$ 0,34 |
| 8 | Saladas 3 tipos | Livre | R$ 1,01 |
| 10 | Guarnição 1 | Porcionada | R$ 0,39 |
| 12 | Proteína (90g + 90g) | Porcionado | R$ 3,90 |
| 14 | Sobremesa | 1 | R$ 0,41 |
| 16 | Suco em pó | Livre | R$ 0,12 |
| 18 | Temperos saladas | Livre | R$ 0,12 |
| 20 | Café cortesia | - | R$ 0,09 |
| 22 | Adicional Prato Light/Vegano/Fruta | - | R$ 0,04 |
| 24 | Adicional Prato Show | - | R$ 0,04 |
| 29 | Kit descartáveis | - | R$ 0,16 |
| 31 | Kit limpeza | - | R$ 0,09 |
| **32** | **TOTAL POR PESSOA** | | **R$ 7,17** |

**Observações de layout:**
- Linhas em branco entre grupos (7, 9, 11, 13, 15, 17, 19, 21, 23, 25)
- Linhas 26-28, 30 são headers de grupo (Temperos, Descartáveis, Limpeza) com valor 0
- Coluna F usada para observações (ex: "incluso Bolo dos Aniversariantes")

**Seção de Frequência de Proteínas (a partir da linha 34):**

Linha 34 (merged): "PADRÃO NUTRS 90 g"
Linha 35: Headers → Incidências | quantidade | descrição

| Proteína | Qtde/mês | Preparações |
|----------|----------|-------------|
| Bovinos (nobre) | 5 | assado, grelhado |
| Bovinos (econômico) | 8 | cubos, iscas, moído, desfiado |
| Suíno | 9 | cubos, iscas, moído, assado, grelhado, desfiado |
| Aves (econômico) | 6 | iscas, cubos, moído, desfiado |
| Aves (filé/grelhado) | 10 | fatiado, grelhado, ao molho |
| Aves (assado c/ osso) | 2 | assado com osso |
| Peixe | 1 | grelhado, assado, cozido, frito |
| Embutidos | 8 | almôndegas, hamburguer, toscana, nuggets, calabresa, salsicha, linguiça |
| Massas | 7 | capelete, nhoque, lasanha, torta, rondelle |
| Miúdos | 4 | fígado, moela |

**Total incidências:** 60 (≈ 3 meses de cardápio, ~20 dias/mês)

**Seção Temperos (linha 47):**
Linha 47-48 (merged B47:E48): "óleo composto, farinha de mandioca fina, vinagre, sal (sachê)"

---

### Aba 2: "Preparações PTN" — Catálogo de Receitas com Custo

**Header:**
- Linha 1 (merged A1:D1): "Preparações Consideradas"
- Linha 3: PP1 | Custo R$ 5,54 Tabela Sisnutrs | PP2 | Custo R$ 5,54 Tabela Sisnutrs

**Layout: 4 colunas lado a lado**
- A = Nome receita PP1
- B = Custo PP1
- C = Nome receita PP2
- D = Custo PP2

**PP1 (27 receitas) — Range de custo: R$ 1,80 a R$ 5,05:**

| Receita | Custo |
|---------|-------|
| coxa assada | 1,80 |
| coxa e sobrecoxa | 1,96 |
| coxinha da asa | 2,04 |
| sobrecoxa | 2,18 |
| filé de frango à milanesa | 2,24 |
| espetinho fgo à milanesa | 2,29 |
| coxa caipira | 2,29 |
| lombo ao m. laranja | 2,30 |
| bife de pernil acebolado | 2,39 |
| filé mignon suíno | 2,40 |
| frango surpresa | 2,60 |
| filé de coxa acebolada | 2,61 |
| tender ao m abacaxi | 2,72 |
| sobrecoxa | 2,79 |
| jabonê | 2,99 |
| bife copa lombo milanesa | 3,03 |
| cupim | 3,18 |
| lagarto | 3,47 |
| merluza | 3,74 |
| cx duro | 3,81 |
| feijoada 4x | 3,97 |
| tilápia | 4,03 |
| maminha | 4,05 |
| medalhão | 4,23 |
| bife acebolado | 4,58 |
| bife à rolê | 4,78 |
| bife à milanesa | 5,05 |

**PP2 (30 receitas) — Range de custo: R$ 1,48 a R$ 4,02:**

| Receita | Custo |
|---------|-------|
| torta de frango c/ requeijão | 1,48 |
| frango cremoso | 1,66 |
| ling frango acebolada | 1,67 |
| panqueca de frango ao sugo | 1,67 |
| salsicha americana | 1,69 |
| fricassê | 1,75 |
| nugget's | 1,79 |
| rondelli de frios ao sugo | 1,82 |
| pernil desfiado | 2,01 |
| escondidinho de carne | 2,02 |
| panqueca de carne ao sugo | 2,02 |
| croquete de carne | 2,11 |
| almôndega caseira ao sugo | 2,14 |
| calabresa acebolada | 2,16 |
| toscana acebolada | 2,16 |
| rocambole de carne | 2,21 |
| pastel de carne | 2,28 |
| rocambole suíno | 2,31 |
| puchero | 2,40 |
| cassoulet | 2,47 |
| estrogonoff de frango | 2,60 |
| lasanha bolonhesa | 2,71 |
| carne louca | 2,85 |
| filé de coxa c/ quiabo | 2,87 |
| filé de coxa c/ pimentão | 2,95 |
| filé de coxa xadrez | 2,95 |
| iscas de carne c/ legumes | 3,04 |
| carne de panela c/ batata | 3,20 |
| costela c/ mandioca | 3,26 |
| estrogonoff de carne | 4,02 |

---

## Regras de Negócio para Geração Automática

1. **Padrão gramatura:** 90g por proteína (PP1 + PP2 = 180g total)
2. **Frequência proteínas:** Total ~60 incidências = ~3 meses de cardápio (20 dias úteis/mês)
3. **Custo referência proteínas:** R$ 5,54 tabela Sisnutrs (coluna B3/D3 da aba 2)
4. **Serviço:** Arroz/Feijão/Saladas/Suco/Temperos = "Livre" | Proteína/Guarnição = "Porcionado"
5. **Itens opcionais:** Prato Light/Vegano, Prato Show, Café — podem ser incluídos ou não
6. **Descartáveis e Limpeza:** Incluir quando não há cozinha própria no cliente
7. **Coluna F:** Observações livres (ex: "incluso Bolo dos Aniversariantes")

## Variáveis Configuráveis por Proposta

- Quantidade de refeições/dia
- Dias por semana
- Tipo de suco (pó vs natural — muda custo)
- Quantidade de sobremesas (1 ou 2)
- Quantidade de saladas (2 ou 3)
- Incluir café cortesia (sim/não)
- Incluir descartáveis (sim/não)
- Incluir limpeza (sim/não)
- Gramatura proteína (90g padrão, pode variar)
- Frequência de cada tipo de proteína

## Formatação Visual do XLSX

- Cells merged para títulos
- Sem bordas internas pesadas — visual limpo
- Linhas em branco como separadores entre grupos
- Coluna E alinhada à direita com formato R$ 0,00
- Header em negrito
- Título principal em fonte maior
- Cores: manter discreto, sem excesso de cor
- Logo NUTRS no topo (quando disponível)
