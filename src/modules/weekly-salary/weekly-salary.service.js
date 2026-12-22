
const mongoose = require("mongoose");

const WeeklySalary = require("./weekly-salary.model");
const Employee = require("../employee/employee.model");
const EmployeeAttendance = require(
  "../employee-attendance/employee-attendance.model"
);

const FinanceCategory = require(
  "../finance-category/finance-category.model"
);

const FinanceTransaction = require(
  "../finance-transaction/finance-transaction.model"
);

const {
  createTransaction,
  updateTransaction,
} = require(
  "../finance-transaction/finance-transaction.service"
);

// =========================
// GET WEEK START / END
// Sunday → Saturday
// =========================

const getWeekRange = (date) => {
  const currentDate = new Date(date);
  const day = currentDate.getDay();

  const weekStartDate = new Date(currentDate);
  weekStartDate.setDate(currentDate.getDate() - day);
  weekStartDate.setHours(0, 0, 0, 0);

  const weekEndDate = new Date(weekStartDate);
  weekEndDate.setDate(weekStartDate.getDate() + 6);
  weekEndDate.setHours(23, 59, 59, 999);

  return { weekStartDate, weekEndDate };
};

// =========================
// CALCULATE EMPLOYEE SALARY
// =========================

const calculateEmployeeSalary = (
  employee,
  employeeAttendance
) => {
  let workingDays = 0;
  let halfDays = 0;
  let leaveDays = 0;
  let totalWorkingHours = 0;
  let totalOTHours = 0;
  let totalOTAmount = 0;
  let totalAdvance = 0;

  employeeAttendance.days.forEach((day) => {
    if (day.status === "Working") workingDays++;
    if (day.status === "Half Day") halfDays++;
    if (day.status === "Leave") leaveDays++;

    totalWorkingHours += Number(day.workingHours || 0);

    const otHours = Number(day.otHours || 0);
    totalOTHours += otHours;

    if (otHours >= 5) {
      totalOTAmount += Number(employee.dailyWage || 0);
    } else {
      totalOTAmount += otHours * 50;
    }

    totalAdvance += Number(day.advance?.amount || 0);
  });

  const dailyWage = Number(employee.dailyWage || 0);

  const basicSalary =
    workingDays * dailyWage +
    halfDays * (dailyWage / 2);

  const otAmount = totalOTAmount;
  const grossSalary = basicSalary + otAmount;

  const finalPayable = Math.max(
    grossSalary - totalAdvance,
    0
  );

  return {
    employeeId: employee._id,
    name: employee.name,
    workingDays,
    halfDays,
    leaveDays,
    totalWorkingHours,
    totalOTHours,
    dailyWage,
    basicSalary,
    otAmount,
    grossSalary,
    totalAdvance,
    finalPayable,
  };
};

// =========================
// PROCESS ONE EMPLOYEE
// WEEKLY SALARY
// =========================

const processEmployeeWeeklySalary = async ({
  weekStartDate,
  weekEndDate,
  employeeId,
  session = null,
}) => {
  if (!weekStartDate || !weekEndDate || !employeeId) {
    throw new Error(
      "Week dates and employee ID are required"
    );
  }

  const attendance = await EmployeeAttendance.findOne({
    weekStartDate,
    weekEndDate,
  }).session(session);

  if (!attendance) {
    throw new Error(
      "Employee attendance not found for this week"
    );
  }

  const employee = await Employee.findById(employeeId)
    .session(session);

  if (!employee) {
    throw new Error(`Employee not found: ${employeeId}`);
  }

  let employeeAttendance = null;

  for (const location of attendance.locations) {
    const foundEmployee = location.employees.find(
      (item) =>
        item.employeeId.toString() === employeeId.toString()
    );

    if (foundEmployee) {
      employeeAttendance = foundEmployee;
      break;
    }
  }

  if (!employeeAttendance) {
    throw new Error(
      `Attendance not found for employee: ${employee.name}`
    );
  }

  const salaryEmployee = calculateEmployeeSalary(
    employee,
    employeeAttendance
  );

  let weeklySalary = await WeeklySalary.findOne({
    weekStartDate,
    weekEndDate,
  }).session(session);

  if (!weeklySalary) {
    try {
      const employeeData = {
        ...salaryEmployee,
        paidAmount: 0,
        paymentStatus: "Unpaid",
        paymentDate: null,
        paymentRemark: "",
      };

      if (session) {
        [weeklySalary] = await WeeklySalary.create(
          [{
            weekStartDate,
            weekEndDate,
            employees: [employeeData],
            paid: false,
          }],
          { session }
        );
      } else {
        weeklySalary = await WeeklySalary.create({
          weekStartDate,
          weekEndDate,
          employees: [employeeData],
          paid: false,
        });
      }

      return weeklySalary;
    } catch (error) {
      if (error.code !== 11000 || session) {
        throw error;
      }

      weeklySalary = await WeeklySalary.findOne({
        weekStartDate,
        weekEndDate,
      });

      if (!weeklySalary) throw error;
    }
  }

  const existingEmployeeIndex =
    weeklySalary.employees.findIndex(
      (item) =>
        item.employeeId.toString() === employeeId.toString()
    );

  if (existingEmployeeIndex !== -1) {
    const existingEmployee =
      weeklySalary.employees[existingEmployeeIndex];

    // Preserve existing payment details
    weeklySalary.employees[existingEmployeeIndex] = {
      ...salaryEmployee,
      paidAmount: existingEmployee.paidAmount || 0,
      paymentStatus:
        existingEmployee.paymentStatus || "Unpaid",
      paymentDate: existingEmployee.paymentDate || null,
      paymentRemark: existingEmployee.paymentRemark || "",
    };
  } else {
    weeklySalary.employees.push({
      ...salaryEmployee,
      paidAmount: 0,
      paymentStatus: "Unpaid",
      paymentDate: null,
      paymentRemark: "",
    });
  }

  await weeklySalary.save(session ? { session } : {});

  return weeklySalary;
};

// =========================
// CREATE WEEKLY SALARY
// =========================

const createWeeklySalary = async (data) => {
  const {
    weekStartDate,
    weekEndDate,
    employees,
    paid = false,
  } = data;

  if (!weekStartDate || !weekEndDate) {
    throw new Error(
      "Week start date and week end date are required"
    );
  }

  if (!Array.isArray(employees) || employees.length === 0) {
    throw new Error("Employees are required");
  }

  const existingSalary = await WeeklySalary.findOne({
    weekStartDate,
    weekEndDate,
  });

  if (existingSalary) {
    throw new Error(
      "Weekly salary already exists for this week"
    );
  }

  const attendance = await EmployeeAttendance.findOne({
    weekStartDate,
    weekEndDate,
  });

  if (!attendance) {
    throw new Error(
      "Employee attendance not found for this week"
    );
  }

  const salaryEmployees = [];

  for (const employeeData of employees) {
    const employee = await Employee.findById(
      employeeData.employeeId
    );

    if (!employee) {
      throw new Error(
        `Employee not found: ${employeeData.employeeId}`
      );
    }

    let employeeAttendance = null;

    for (const location of attendance.locations) {
      const foundEmployee = location.employees.find(
        (item) =>
          item.employeeId.toString() ===
          employeeData.employeeId.toString()
      );

      if (foundEmployee) {
        employeeAttendance = foundEmployee;
        break;
      }
    }

    if (!employeeAttendance) {
      throw new Error(
        `Attendance not found for employee: ${employee.name}`
      );
    }

    const salaryEmployee = calculateEmployeeSalary(
      employee,
      employeeAttendance
    );

    salaryEmployees.push({
      ...salaryEmployee,
      paidAmount: 0,
      paymentStatus: "Unpaid",
      paymentDate: null,
      paymentRemark: "",
    });
  }

  const weeklySalary = await WeeklySalary.create({
    weekStartDate,
    weekEndDate,
    employees: salaryEmployees,
    paid,
  });

  return weeklySalary;
};

// =========================
// UPDATE EMPLOYEE PAYMENT
// FINANCE TRANSACTION
// =========================

const updateEmployeePayment = async (
  weeklySalaryId,
  data,
  userId
) => {
  const {
    employeeId,
    paidAmount,
    paymentStatus,
    paymentDate,
    paymentRemark = "",
  } = data;

  if (!mongoose.Types.ObjectId.isValid(weeklySalaryId)) {
    throw new Error("Invalid weekly salary ID");
  }

  if (!mongoose.Types.ObjectId.isValid(employeeId)) {
    throw new Error("Invalid employee ID");
  }

  if (!["Paid", "Unpaid"].includes(paymentStatus)) {
    throw new Error("Invalid payment status");
  }

  const amount = Number(paidAmount);

  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Payment amount must be zero or greater");
  }

  if (paymentStatus === "Paid" && !paymentDate) {
    throw new Error("Payment date is required");
  }

  const session = await mongoose.startSession();

  let updatedSalary;

  try {
    await session.withTransaction(async () => {
      const weeklySalary = await WeeklySalary.findById(
        weeklySalaryId
      ).session(session);

      if (!weeklySalary) {
        throw new Error("Weekly salary not found");
      }

      const employeeIndex =
        weeklySalary.employees.findIndex(
          (item) =>
            item.employeeId.toString() ===
            employeeId.toString()
        );

      if (employeeIndex === -1) {
        throw new Error(
          "Employee not found in this weekly salary"
        );
      }

      const salaryEmployee =
        weeklySalary.employees[employeeIndex];

      const category = await FinanceCategory.findOne({
        name: "Weekly-Salary",
        type: "expense",
      }).session(session);

      if (!category) {
        throw new Error(
          "Weekly-Salary finance category not found"
        );
      }

      const sourceData = {
        sourceModule: "Weekly-Salary",
        sourceId: weeklySalary._id,
        sourcePaymentId: salaryEmployee.employeeId,
        sourceType: "employee-weekly-salary",
      };

      const existingTransaction =
        await FinanceTransaction.findOne({
          ...sourceData,
          isDeleted: false,
        }).session(session);

      const transactionAmount =
        paymentStatus === "Paid" ? amount : 0;

      const transactionData = {
        entryMode: "automatic",
        type: "expense",
        categoryId: category._id,
        amount: transactionAmount,
        transactionDate: paymentDate
          ? new Date(paymentDate)
          : new Date(),
        paymentMethod: "cash",
        description: paymentRemark
          ? `Weekly Salary - ${salaryEmployee.name} - ${paymentRemark}`
          : `Weekly Salary - ${salaryEmployee.name}`,
        ...sourceData,
      };

      if (existingTransaction) {
        // Existing transaction → UPDATE only
        await updateTransaction(
          existingTransaction._id,
          transactionData,
          userId,
          { sourceModule: "Weekly-Salary", session }
        );
      } else if (paymentStatus === "Paid") {
        // First payment → CREATE
        await createTransaction(
          transactionData,
          userId,
          {
            sourceModule: "Weekly-Salary",
            session,
          }
        );
      }

      salaryEmployee.paidAmount = amount;
      salaryEmployee.paymentStatus = paymentStatus;
      salaryEmployee.paymentDate = paymentDate
        ? new Date(paymentDate)
        : null;
      salaryEmployee.paymentRemark = paymentRemark;

      await weeklySalary.save({ session });

      updatedSalary = weeklySalary;
    });
  } finally {
    await session.endSession();
  }

  return updatedSalary;
};

// =========================
// GET ALL WEEKLY SALARIES
// =========================

const getAllWeeklySalary = async () => {
  return await WeeklySalary.find()
    .populate(
      "employees.employeeId",
      "_id employeeCode name phone"
    )
    .sort({
      weekStartDate: -1,
      createdAt: -1,
    });
};

// =========================
// GET WEEKLY SALARY BY ID
// =========================

const getWeeklySalaryById = async (id) => {
  const salary = await WeeklySalary.findById(id)
    .populate(
      "employees.employeeId",
      "_id employeeCode name phone"
    );

  if (!salary) {
    throw new Error("Weekly salary not found");
  }

  return salary;
};

// =========================
// UPDATE WEEKLY SALARY
// =========================

const updateWeeklySalary = async (id, data) => {
  const salary = await WeeklySalary.findById(id);

  if (!salary) {
    throw new Error("Weekly salary not found");
  }

  if (data.weekStartDate !== undefined) {
    salary.weekStartDate = data.weekStartDate;
  }

  if (data.weekEndDate !== undefined) {
    salary.weekEndDate = data.weekEndDate;
  }

  if (data.employees !== undefined) {
    for (const incomingEmployee of data.employees) {
      const existingEmployee = salary.employees.find(
        (item) =>
          item.employeeId.toString() ===
          incomingEmployee.employeeId.toString()
      );

      if (existingEmployee) {
        const paymentFields = {
          paidAmount: existingEmployee.paidAmount || 0,
          paymentStatus:
            existingEmployee.paymentStatus || "Unpaid",
          paymentDate: existingEmployee.paymentDate || null,
          paymentRemark: existingEmployee.paymentRemark || "",
        };

        Object.assign(existingEmployee, incomingEmployee, paymentFields);
      } else {
        salary.employees.push({
          ...incomingEmployee,
          paidAmount: 0,
          paymentStatus: "Unpaid",
          paymentDate: null,
          paymentRemark: "",
        });
      }
    }
  }

  if (data.paid !== undefined) {
    salary.paid = data.paid;
  }

  await salary.save();

  return salary;
};

// =========================
// DELETE WEEKLY SALARY
// =========================

const deleteWeeklySalary = async (id) => {
  const salary = await WeeklySalary.findById(id);

  if (!salary) {
    throw new Error("Weekly salary not found");
  }

  await WeeklySalary.findByIdAndDelete(id);

  return {
    message: "Weekly salary deleted successfully",
    id,
  };
};

// =========================
// EXPORT
// =========================

module.exports = {
  createWeeklySalary,
  processEmployeeWeeklySalary,
  updateEmployeePayment,
  getAllWeeklySalary,
  getWeeklySalaryById,
  updateWeeklySalary,
  deleteWeeklySalary,
};