       IDENTIFICATION DIVISION.
       PROGRAM-ID. TAXCALC.
      *----------------------------------------------------------------*
      * ANNUAL INCOME TAX AND MONTHLY TDS FOR ONE EMPLOYEE.            *
      * CALLED BY PAYROLL. SLAB RATES COME FROM COPYBOOK TAXSLAB.      *
      *----------------------------------------------------------------*
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       COPY TAXSLAB.
       01  WS-WORK.
           05  WS-UPPER            PIC 9(9)V99.
           05  WS-PORTION          PIC 9(9)V99.
           05  WS-SLAB-TAX         PIC 9(9)V99.
       LINKAGE SECTION.
       01  LK-GROSS-ANN            PIC 9(9)V99.
       01  LK-TAX-RESULT.
           05  LK-TAXABLE-ANN      PIC 9(9)V99.
           05  LK-TAX-ANN          PIC 9(9)V99.
           05  LK-CESS-ANN         PIC 9(7)V99.
           05  LK-TDS-MON          PIC 9(7)V99.
       PROCEDURE DIVISION USING LK-GROSS-ANN LK-TAX-RESULT.
       0000-MAIN.
           INITIALIZE LK-TAX-RESULT
           PERFORM 1000-COMPUTE-TAXABLE
           PERFORM 2000-COMPUTE-SLAB-TAX
           PERFORM 3000-APPLY-REBATE
           PERFORM 4000-COMPUTE-CESS-TDS
           GOBACK.
       1000-COMPUTE-TAXABLE.
           IF LK-GROSS-ANN > TAX-STD-DEDUCTION
               COMPUTE LK-TAXABLE-ANN =
                   LK-GROSS-ANN - TAX-STD-DEDUCTION
           ELSE
               MOVE ZERO TO LK-TAXABLE-ANN
           END-IF.
       2000-COMPUTE-SLAB-TAX.
           PERFORM 2100-TAX-ONE-SLAB
               VARYING SLAB-IX FROM 1 BY 1
               UNTIL SLAB-IX > TAX-SLAB-COUNT.
       2100-TAX-ONE-SLAB.
           IF LK-TAXABLE-ANN > SLAB-LOWER (SLAB-IX)
               IF SLAB-IX < TAX-SLAB-COUNT
                   IF LK-TAXABLE-ANN > SLAB-LOWER (SLAB-IX + 1)
                       MOVE SLAB-LOWER (SLAB-IX + 1) TO WS-UPPER
                   ELSE
                       MOVE LK-TAXABLE-ANN TO WS-UPPER
                   END-IF
               ELSE
                   MOVE LK-TAXABLE-ANN TO WS-UPPER
               END-IF
               COMPUTE WS-PORTION = WS-UPPER - SLAB-LOWER (SLAB-IX)
               COMPUTE WS-SLAB-TAX ROUNDED =
                   WS-PORTION * SLAB-RATE (SLAB-IX)
               ADD WS-SLAB-TAX TO LK-TAX-ANN
           END-IF.
       3000-APPLY-REBATE.
      *    SECTION 87A REBATE: NO TAX UP TO THE REBATE LIMIT.
      *    SIMPLIFICATION: NO MARGINAL RELIEF ABOVE THE LIMIT.
           IF LK-TAXABLE-ANN NOT > TAX-REBATE-LIMIT
               MOVE ZERO TO LK-TAX-ANN
           END-IF.
       4000-COMPUTE-CESS-TDS.
           COMPUTE LK-CESS-ANN ROUNDED = LK-TAX-ANN * TAX-CESS-RATE
           COMPUTE LK-TDS-MON ROUNDED =
               (LK-TAX-ANN + LK-CESS-ANN) / 12.
