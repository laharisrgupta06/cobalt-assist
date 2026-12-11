       IDENTIFICATION DIVISION.
       PROGRAM-ID. PAYROLL.
      *----------------------------------------------------------------*
      * MONTHLY PAYROLL BATCH.                                         *
      * READS THE EMPLOYEE MASTER, COMPUTES GROSS PAY, CALLS TAXCALC   *
      * FOR TAX AND TDS, AND WRITES ONE PAYSLIP RECORD PER EMPLOYEE.   *
      *----------------------------------------------------------------*
       ENVIRONMENT DIVISION.
       INPUT-OUTPUT SECTION.
       FILE-CONTROL.
           SELECT EMP-FILE ASSIGN TO "EMPIN"
               ORGANIZATION IS LINE SEQUENTIAL
               FILE STATUS IS WS-EMP-STATUS.
           SELECT PAY-FILE ASSIGN TO "PAYOUT"
               ORGANIZATION IS LINE SEQUENTIAL
               FILE STATUS IS WS-PAY-STATUS.
       DATA DIVISION.
       FILE SECTION.
       FD  EMP-FILE.
       COPY EMPREC.
       FD  PAY-FILE.
       COPY PAYREC.
       WORKING-STORAGE SECTION.
       01  WS-EMP-STATUS           PIC XX.
       01  WS-PAY-STATUS           PIC XX.
       01  WS-EOF-FLAG             PIC X       VALUE "N".
           88  WS-EOF                          VALUE "Y".
       01  WS-COUNTERS.
           05  WS-READ-COUNT       PIC 9(5)    VALUE ZERO.
           05  WS-WRITE-COUNT      PIC 9(5)    VALUE ZERO.
       01  WS-GROSS-MON            PIC 9(7)V99.
       01  WS-GROSS-ANN            PIC 9(9)V99.
       01  WS-TAX-RESULT.
           05  WS-TAXABLE-ANN      PIC 9(9)V99.
           05  WS-TAX-ANN          PIC 9(9)V99.
           05  WS-CESS-ANN         PIC 9(7)V99.
           05  WS-TDS-MON          PIC 9(7)V99.
       PROCEDURE DIVISION.
       0000-MAIN.
           PERFORM 1000-INITIALIZE
           PERFORM 2000-PROCESS-EMPLOYEE UNTIL WS-EOF
           PERFORM 9000-FINALIZE
           STOP RUN.
       1000-INITIALIZE.
           OPEN INPUT EMP-FILE
           IF WS-EMP-STATUS NOT = "00"
               DISPLAY "PAYROLL: CANNOT OPEN EMPIN, STATUS "
                       WS-EMP-STATUS
               MOVE 16 TO RETURN-CODE
               STOP RUN
           END-IF
           OPEN OUTPUT PAY-FILE
           PERFORM 1100-READ-EMPLOYEE.
       1100-READ-EMPLOYEE.
           READ EMP-FILE
               AT END SET WS-EOF TO TRUE
               NOT AT END ADD 1 TO WS-READ-COUNT
           END-READ.
       2000-PROCESS-EMPLOYEE.
           PERFORM 2100-COMPUTE-GROSS
           CALL "TAXCALC" USING WS-GROSS-ANN WS-TAX-RESULT
           PERFORM 2200-BUILD-PAYSLIP
           WRITE PAY-REC
           ADD 1 TO WS-WRITE-COUNT
           PERFORM 1100-READ-EMPLOYEE.
       2100-COMPUTE-GROSS.
           COMPUTE WS-GROSS-MON =
               EMP-BASIC-MON + EMP-HRA-MON + EMP-SPL-MON
           COMPUTE WS-GROSS-ANN = WS-GROSS-MON * 12.
       2200-BUILD-PAYSLIP.
           MOVE EMP-ID              TO PAY-EMP-ID
           MOVE EMP-DEPT            TO PAY-DEPT
           MOVE WS-GROSS-MON        TO PAY-GROSS-MON
           MOVE WS-GROSS-ANN        TO PAY-GROSS-ANN
           MOVE WS-TAXABLE-ANN      TO PAY-TAXABLE-ANN
           MOVE WS-TAX-ANN          TO PAY-TAX-ANN
           MOVE WS-CESS-ANN         TO PAY-CESS-ANN
           MOVE WS-TDS-MON          TO PAY-TDS-MON
           COMPUTE PAY-NET-MON = WS-GROSS-MON - WS-TDS-MON.
       9000-FINALIZE.
           CLOSE EMP-FILE PAY-FILE
           DISPLAY "PAYROLL: READ " WS-READ-COUNT
                   " WRITTEN " WS-WRITE-COUNT.
